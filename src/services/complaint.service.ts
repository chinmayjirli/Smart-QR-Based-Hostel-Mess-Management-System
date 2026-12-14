import { ComplaintStatus, Role } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { BadRequestError, NotFoundError } from "@/lib/errors";
import { adminChannel, studentChannel } from "@/lib/realtime/types";
import { type Clock, resolveNow } from "@/lib/time/clock";
import { auditLogRepository } from "@/repositories/audit-log.repository";
import { createAdminNotificationsInTx } from "@/services/notification.service";
import {
  dispatchCommittedRealtimeEvents,
  recordRealtimeEventsInTx,
} from "@/services/realtime.service";

export async function submitComplaint(input: {
  userId: string;
  subject: string;
  message: string;
  now?: Date;
  clock?: Clock;
}) {
  const now = resolveNow(input.clock, input.now);
  const subject = input.subject.trim();
  const message = input.message.trim();
  if (subject.length < 3 || message.length < 5) {
    throw new BadRequestError("Please enter a subject and detailed feedback message.");
  }

  const { created, events } = await prisma.$transaction(async (tx) => {
    const profile = await tx.studentProfile.findUnique({
      where: { userId: input.userId },
      include: { user: { select: { name: true } } },
    });
    if (!profile) throw new NotFoundError("Student profile not found.");

    const row = await tx.complaint.create({
      data: {
        studentId: profile.id,
        subject,
        message,
        status: ComplaintStatus.OPEN,
        createdAt: now,
      },
    });

    const notifEvents = await createAdminNotificationsInTx(tx, {
      type: "NEW_COMPLAINT",
      title: "New Student Complaint",
      body: `${profile.user.name} (${profile.messId ?? profile.usn ?? "Student"}): ${subject}`,
      payloadJson: { complaintId: row.id, studentProfileId: profile.id },
      createdAt: now,
    });

    const outbox = await recordRealtimeEventsInTx(tx, [
      {
        channel: adminChannel(),
        eventType: "complaint.submitted",
        entityType: "Complaint",
        entityId: row.id,
        payload: {
          complaintId: row.id,
          subject: row.subject,
          studentName: profile.user.name,
          messId: profile.messId,
        },
        createdAt: now,
      },
    ]);

    return { created: row, events: [...notifEvents, ...outbox] };
  });

  dispatchCommittedRealtimeEvents(events);
  return { submitted: true, complaint: created };
}

export async function listComplaintsForStudent(userId: string) {
  const profile = await prisma.studentProfile.findUnique({
    where: { userId },
    select: { id: true },
  });
  if (!profile) throw new NotFoundError("Student profile not found.");

  return prisma.complaint.findMany({
    where: { studentId: profile.id },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      subject: true,
      message: true,
      status: true,
      adminResponse: true,
      resolvedAt: true,
      createdAt: true,
    },
    take: 50,
  });
}

export async function listComplaintsForAdmin() {
  return prisma.complaint.findMany({
    orderBy: [{ isReadByAdmin: "asc" }, { createdAt: "desc" }],
    include: {
      student: {
        select: {
          messId: true,
          usn: true,
          roomNumber: true,
          user: { select: { name: true } },
        },
      },
    },
    take: 100,
  });
}

export async function markComplaintReadByAdmin(
  adminUserId: string,
  complaintId: string,
  clock?: Clock
) {
  const now = resolveNow(clock);
  const { updated, events } = await prisma.$transaction(async (tx) => {
    const existing = await tx.complaint.findUnique({
      where: { id: complaintId },
      include: { student: { select: { userId: true } } },
    });
    if (!existing) throw new NotFoundError("Complaint not found.");

    const nextStatus =
      existing.status === ComplaintStatus.OPEN ? ComplaintStatus.IN_REVIEW : existing.status;

    const saved = await tx.complaint.update({
      where: { id: complaintId },
      data: {
        isReadByAdmin: true,
        readAt: existing.readAt ?? now,
        readById: adminUserId,
        status: nextStatus,
      },
    });

    const outbox = await recordRealtimeEventsInTx(tx, [
      {
        channel: adminChannel(),
        eventType: "complaint.updated",
        entityType: "Complaint",
        entityId: saved.id,
        payload: { complaintId: saved.id, status: saved.status, isReadByAdmin: true },
        createdAt: now,
      },
      {
        channel: studentChannel(existing.student.userId),
        eventType: "complaint.updated",
        entityType: "Complaint",
        entityId: saved.id,
        payload: {
          complaintId: saved.id,
          status: saved.status,
          hasResponse: Boolean(saved.adminResponse),
        },
        createdAt: now,
      },
    ]);

    return { updated: saved, events: outbox };
  });

  dispatchCommittedRealtimeEvents(events);
  return updated;
}

export async function updateComplaintByAdmin(input: {
  adminUserId: string;
  complaintId: string;
  status: ComplaintStatus;
  adminResponse?: string;
  ipAddress: string;
  now?: Date;
  clock?: Clock;
}) {
  const now = resolveNow(input.clock, input.now);
  const trimmedResponse = input.adminResponse?.trim() || null;

  const { updated, events } = await prisma.$transaction(async (tx) => {
    const existing = await tx.complaint.findUnique({
      where: { id: input.complaintId },
      include: { student: { select: { id: true, userId: true } } },
    });
    if (!existing) throw new NotFoundError("Complaint not found.");

    const saved = await tx.complaint.update({
      where: { id: input.complaintId },
      data: {
        status: input.status,
        adminResponse: trimmedResponse ?? existing.adminResponse,
        isReadByAdmin: true,
        readAt: existing.readAt ?? now,
        readById: existing.readById ?? input.adminUserId,
        resolvedAt: input.status === ComplaintStatus.RESOLVED ? now : null,
        resolvedById: input.status === ComplaintStatus.RESOLVED ? input.adminUserId : null,
      },
    });

    const notif = await tx.notification.create({
      data: {
        userId: existing.student.userId,
        type: "COMPLAINT_UPDATED",
        title: `Complaint ${input.status === ComplaintStatus.RESOLVED ? "Resolved" : "In Review"}: ${saved.subject}`,
        body: saved.adminResponse
          ? saved.adminResponse
          : `Your complaint status changed to ${input.status}.`,
        payloadJson: { complaintId: saved.id, status: saved.status },
        channel: "IN_APP",
        createdAt: now,
      },
    });

    await auditLogRepository.insert(
      {
        actorId: input.adminUserId,
        actorRole: Role.ADMIN,
        action: "COMPLAINT_STATUS_UPDATED",
        targetType: "Complaint",
        targetId: saved.id,
        beforeJson: { status: existing.status, adminResponse: existing.adminResponse },
        afterJson: { status: saved.status, adminResponse: saved.adminResponse },
        ipAddress: input.ipAddress,
        createdAt: now,
      },
      tx
    );

    const outbox = await recordRealtimeEventsInTx(tx, [
      {
        channel: studentChannel(existing.student.userId),
        eventType: "complaint.updated",
        entityType: "Complaint",
        entityId: saved.id,
        payload: {
          complaintId: saved.id,
          status: saved.status,
          hasResponse: Boolean(saved.adminResponse),
        },
        createdAt: now,
      },
      {
        channel: studentChannel(existing.student.userId),
        eventType: "notification.created",
        entityType: "Notification",
        entityId: notif.id,
        payload: {
          notificationId: notif.id,
          type: "COMPLAINT_UPDATED",
          title: notif.title,
          body: notif.body,
        },
        createdAt: now,
      },
      {
        channel: adminChannel(),
        eventType: "complaint.updated",
        entityType: "Complaint",
        entityId: saved.id,
        payload: { complaintId: saved.id, status: saved.status, isReadByAdmin: true },
        createdAt: now,
      },
    ]);

    return { updated: saved, events: outbox };
  });

  dispatchCommittedRealtimeEvents(events);
  return updated;
}
