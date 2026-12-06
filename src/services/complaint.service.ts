import { prisma } from "@/lib/db/prisma";
import { BadRequestError, NotFoundError } from "@/lib/errors";
import { type Clock, resolveNow } from "@/lib/time/clock";

export async function submitComplaint(input: {
  userId: string;
  subject: string;
  message: string;
  now?: Date;
  clock?: Clock;
}) {
  const now = resolveNow(input.clock, input.now);
  const profile = await prisma.studentProfile.findUnique({ where: { userId: input.userId } });
  if (!profile) throw new NotFoundError("Student profile not found.");

  const subject = input.subject.trim();
  const message = input.message.trim();
  if (subject.length < 3 || message.length < 5) {
    throw new BadRequestError("Please enter a subject and detailed feedback message.");
  }

  // Students can only send complaints; they see no status and receive no notifications.
  await prisma.complaint.create({
    data: {
      studentId: profile.id,
      subject,
      message,
      createdAt: now,
    },
  });

  return { submitted: true };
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
  return prisma.complaint.update({
    where: { id: complaintId },
    data: {
      isReadByAdmin: true,
      readAt: now,
      readById: adminUserId,
    },
  });
}
