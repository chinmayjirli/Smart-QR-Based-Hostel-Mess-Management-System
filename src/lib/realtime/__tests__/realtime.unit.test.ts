import { ApprovalStatus, Role } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { publishCommittedRealtimeEvents, subscribeRealtimeEvents } from "@/lib/realtime/bus";
import {
  REALTIME_EVENT_TYPES,
  adminChannel,
  broadcastStudentsChannel,
  getAuthorizedChannelsForUser,
  isChannelAuthorizedForUser,
  realtimeEnvelopeSchema,
  sanitizeRealtimePayload,
  studentChannel,
} from "@/lib/realtime/types";

describe("realtime channel authorization & payload sanitization", () => {
  it("computes strict role- and status-scoped channels", () => {
    const adminChannels = getAuthorizedChannelsForUser({
      userId: "admin_1",
      role: Role.ADMIN,
    });
    expect(adminChannels).toEqual(["admin"]);
    expect(isChannelAuthorizedForUser("admin", { userId: "admin_1", role: Role.ADMIN })).toBe(true);
    expect(
      isChannelAuthorizedForUser("student:stu_1", { userId: "admin_1", role: Role.ADMIN })
    ).toBe(false);

    const pendingStudent = {
      userId: "u_pending",
      role: Role.STUDENT,
      approvalStatus: ApprovalStatus.PENDING,
    };
    expect(getAuthorizedChannelsForUser(pendingStudent)).toEqual(["student:u_pending"]);
    expect(isChannelAuthorizedForUser("broadcast:students", pendingStudent)).toBe(false);
    expect(isChannelAuthorizedForUser("student:u_other", pendingStudent)).toBe(false);
    expect(isChannelAuthorizedForUser("admin", pendingStudent)).toBe(false);

    const approvedStudent = {
      userId: "u_ok",
      role: Role.STUDENT,
      approvalStatus: ApprovalStatus.APPROVED,
    };
    expect(getAuthorizedChannelsForUser(approvedStudent)).toEqual([
      "student:u_ok",
      "broadcast:students",
    ]);
    expect(isChannelAuthorizedForUser("broadcast:students", approvedStudent)).toBe(true);
    expect(isChannelAuthorizedForUser("student:u_ok", approvedStudent)).toBe(true);
    expect(isChannelAuthorizedForUser("student:u_other", approvedStudent)).toBe(false);
    expect(isChannelAuthorizedForUser("admin", approvedStudent)).toBe(false);
  });

  it("strips forbidden secrets, tokens, hashes, and phone PII recursively", () => {
    const sanitized = sanitizeRealtimePayload({
      studentName: "Asha",
      messId: "MESS-0001",
      qrSecret: "topsecret",
      rotatingToken: "v1.abc.def",
      passwordHash: "$2b$10$hash",
      phoneEncrypted: "enc",
      phone: "9876543210",
      otp: "123456",
      nested: {
        secret: "hidden",
        serviceRoleKey: "srv_key",
        safeCount: 12,
      },
      items: [{ token: "t1", mealDate: "2026-12-10" }],
    });

    expect(sanitized).toEqual({
      studentName: "Asha",
      messId: "MESS-0001",
      nested: { safeCount: 12 },
      items: [{ mealDate: "2026-12-10" }],
    });
  });

  it("builds valid envelopes and filters bus delivery cleanly on unsubscribe", () => {
    const received: number[] = [];
    const unsub = subscribeRealtimeEvents((evt) => {
      received.push(evt.seq);
    });

    const validEnvelope = realtimeEnvelopeSchema.parse({
      seq: 101,
      channel: adminChannel(),
      eventType: REALTIME_EVENT_TYPES[0],
      entityType: "StudentProfile",
      entityId: "sp_1",
      payload: { studentName: "Test Student" },
      createdAt: new Date().toISOString(),
    });

    publishCommittedRealtimeEvents([validEnvelope]);
    unsub();
    publishCommittedRealtimeEvents([{ ...validEnvelope, seq: 102 }]);

    expect(received).toEqual([101]);
    expect(studentChannel("u1")).toBe("student:u1");
    expect(broadcastStudentsChannel()).toBe("broadcast:students");
  });

  it("ignores empty batch publishes safely", () => {
    const listener = vi.fn();
    const unsub = subscribeRealtimeEvents(listener);
    publishCommittedRealtimeEvents([]);
    unsub();
    expect(listener).not.toHaveBeenCalled();
  });
});
