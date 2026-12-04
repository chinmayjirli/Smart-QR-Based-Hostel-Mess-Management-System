import { Role } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";

const { mockCookies } = vi.hoisted(() => ({
  mockCookies: new Map<string, string>(),
}));

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    get: (name: string) => {
      const val = mockCookies.get(name);
      return val ? { value: val } : undefined;
    },
    set: (name: string, val: string) => mockCookies.set(name, val),
    delete: (name: string) => mockCookies.delete(name),
  })),
}));

vi.mock("@/repositories/user.repository", () => ({
  userRepository: {
    findById: vi.fn(async (id: string) => {
      if (id === "student_user_1") {
        return {
          id: "student_user_1",
          role: Role.STUDENT,
          isActive: true,
          sessionVersion: 1,
          studentProfile: {
            id: "prof_1",
            photoThumbPath: "students/00000000000000000000000000000001/thumb.webp",
            photoFullPath: "students/00000000000000000000000000000001/full.webp",
          },
        };
      }
      return null;
    }),
  },
}));

import { createSessionToken, requireAuth, SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { GET as getAdminStudents } from "@/app/api/admin/students/route";
import { GET as getPhoto } from "@/app/api/files/photo/route";
import { hmacSha256Hex } from "@/lib/security/crypto";
import { NextRequest } from "next/server";

describe("access control & IDOR protection", () => {
  it("blocks unauthenticated and student requests to admin routes", async () => {
    mockCookies.clear();
    const unauthRes = await getAdminStudents(
      new NextRequest("http://localhost:3000/api/admin/students")
    );
    expect(unauthRes.status).toBe(401);

    const studentSession = createSessionToken({
      userId: "student_user_1",
      role: Role.STUDENT,
      sessionVersion: 1,
    });
    mockCookies.set(SESSION_COOKIE_NAME, studentSession.token);

    await expect(requireAuth(Role.ADMIN)).rejects.toThrow(/access/i);
    const forbiddenRes = await getAdminStudents(
      new NextRequest("http://localhost:3000/api/admin/students")
    );
    expect(forbiddenRes.status).toBe(403);
  });

  it("prevents a student from reading another student's signed photo link", async () => {
    const studentSession = createSessionToken({
      userId: "student_user_1",
      role: Role.STUDENT,
      sessionVersion: 1,
    });
    mockCookies.set(SESSION_COOKIE_NAME, studentSession.token);

    const otherPhotoPath = "students/00000000000000000000000000000002/thumb.webp";
    const exp = String(Math.floor(Date.now() / 1000) + 120);
    const sig = hmacSha256Hex(`${otherPhotoPath}:${exp}`);

    const req = new NextRequest(
      `http://localhost:3000/api/files/photo?path=${encodeURIComponent(otherPhotoPath)}&exp=${exp}&sig=${sig}`
    );
    const res = await getPhoto(req);
    expect(res.status).toBe(403);
  });
});
