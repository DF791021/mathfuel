import { adminProcedure, protectedProcedure, router } from "../_core/trpc.js";
import { z } from "zod";
import * as db from "../db.js";
import { TRPCError } from "@trpc/server";
import crypto from "crypto";
import { getMissionOverview } from "../missions/overview.js";

function generateInviteCode(): string {
  // Generate a 6-character alphanumeric code (easy to type for kids/parents)
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // No I/O/0/1 to avoid confusion
  let code = "";
  const bytes = crypto.randomBytes(6);
  for (let i = 0; i < 6; i++) {
    code += chars[bytes[i] % chars.length];
  }
  return code;
}

export const parentRouter = router({
  // ── Student generates an invite code for their parent ──
  generateInviteCode: protectedProcedure.mutation(async ({ ctx }) => {
    // Only students can generate invite codes
    if (ctx.user.userType !== "student") {
      throw new TRPCError({
        code: "FORBIDDEN",
        message: "Only students can generate invite codes.",
      });
    }

    return db.getOrCreateStudentInvite(ctx.user.id, generateInviteCode(), new Date(Date.now() + 24 * 60 * 60 * 1000));
  }),

  getMyParents: protectedProcedure.query(async ({ ctx }) => {
    if (ctx.user.userType !== "student") throw new TRPCError({ code: "FORBIDDEN" });
    return db.getStudentParentSummaries(ctx.user.id);
  }),

  cancelMyInvites: protectedProcedure.mutation(async ({ ctx }) => {
    if (ctx.user.userType !== "student") throw new TRPCError({ code: "FORBIDDEN" });
    if (!await db.cancelStudentInvites(ctx.user.id)) throw new TRPCError({ code: "FORBIDDEN" });
    return { success: true };
  }),

  disconnectParent: protectedProcedure.input(z.object({ parentId: z.number().int().positive() }))
    .mutation(async ({ ctx, input }) => {
      if (ctx.user.userType !== "student" || !await db.cancelStudentInvites(ctx.user.id, input.parentId))
        throw new TRPCError({ code: "FORBIDDEN" });
      return { success: true };
    }),

  // ── Get student's active invite codes ──
  getMyInviteCodes: protectedProcedure.query(async ({ ctx }) => {
    if (ctx.user.userType !== "student") throw new TRPCError({ code: "FORBIDDEN", message: "Only students can view their invite codes." });
    const codes = await db.getStudentInviteCodes(ctx.user.id);
    const now = new Date();
    return codes.filter(c => !c.usedBy && c.expiresAt > now).map((c) => ({
      id: c.id,
      code: c.code,
      expiresAt: c.expiresAt,
      isActive: !c.usedBy && c.expiresAt > now,
    }));
  }),

  // ── Parent redeems an invite code to link to a student ──
  redeemInviteCode: protectedProcedure
    .input(
      z.object({
        code: z
          .string()
          .trim()
          .toUpperCase()
          .regex(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/, "Enter the six-character invite code."),
        relationship: z.string().trim().min(1).max(50).default("parent"),
      })
    )
    .mutation(async ({ ctx, input }) => {
      // Only parents can redeem invite codes
      if (ctx.user.userType !== "parent") {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Only parent accounts can link to students.",
        });
      }

      const result = await db.redeemParentInviteAtomically(ctx.user.id, input.code, input.relationship);
      if (result.status === "throttled") throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: "Too many attempts. Try again in 15 minutes." });
      if (result.status === "invalid") {
        throw new TRPCError({ code: "BAD_REQUEST", message: "The invite code is invalid, expired or already used. Ask your child for a new code." });
      }
      if (result.status === "already_linked") {
        throw new TRPCError({ code: "BAD_REQUEST", message: "You are already linked to this student." });
      }
      return { success: true, studentName: result.studentName, studentId: result.studentId };
    }),

  // ── Legacy: Link a child directly by ID (admin use) ──
  linkChild: adminProcedure
    .input(
      z.object({
        childId: z.number().int(),
        relationship: z.string().default("parent"),
      })
    )
    .mutation(async () => {
      throw new TRPCError({ code: "FORBIDDEN", message: "Family access requires a student-issued invitation." });
    }),

  // ── Get linked children with progress summary ──
  getChildren: protectedProcedure.query(async ({ ctx }) => {
    if (ctx.user.userType !== "parent") throw new TRPCError({ code: "FORBIDDEN", message: "Only parent accounts can view linked students." });
    const links = await db.getParentStudents(ctx.user.id);
    const children = [];
    for (const link of links) {
      const child = await db.getUserById(link.studentId);
      if (child?.userType === "student") {
        const streak = await db.getStudentStreak(link.studentId);
        const mastery = await db.getStudentMastery(link.studentId);
        const recentSessions = await db.getStudentSessions(link.studentId, 5);

        const totalMastered = mastery.filter(
          (m) => m.masteryLevel === "mastered"
        ).length;
        const overallAccuracy =
          mastery.length > 0
            ? Math.round(
                mastery.reduce((sum, m) => sum + m.masteryScore, 0) /
                  mastery.length
              )
            : 0;

        children.push({
          id: child.id,
          name: child.name,
          gradeLevel: child.gradeLevel,
          relationship: link.relationship,
          streak: streak?.currentStreak ?? 0,
          longestStreak: streak?.longestStreak ?? 0,
          totalActiveDays: streak?.totalActiveDays ?? 0,
          skillsMastered: totalMastered,
          totalSkills: mastery.length,
          overallAccuracy,
          recentSessions: recentSessions.map((s) => ({
            id: s.id,
            sessionType: s.sessionType,
            totalProblems: s.totalProblems,
            correctAnswers: s.correctAnswers,
            hintsUsed: s.hintsUsed,
            completedAt: s.completedAt,
          })),
        });
      }
    }
    return children;
  }),

  // ── Get detailed progress for a specific child ──
  getMissionProgress: protectedProcedure
    .input(z.object({ childId: z.number().int().positive() }))
    .query(async ({ ctx, input }) => {
      if (ctx.user.userType !== "parent") {
        throw new TRPCError({ code: "FORBIDDEN", message: "Only a linked parent can view these mission results." });
      }
      const links = await db.getParentStudents(ctx.user.id);
      if (!links.some(link => link.studentId === input.childId)) {
        throw new TRPCError({ code: "FORBIDDEN", message: "You are not linked to this student." });
      }
      return getMissionOverview(input.childId, false);
    }),

  getChildProgress: protectedProcedure
    .input(z.object({ childId: z.number().int() }))
    .query(async ({ ctx, input }) => {
      if (ctx.user.userType !== "parent") throw new TRPCError({ code: "FORBIDDEN", message: "Only a linked parent can view these results." });
      // Verify parent-child link
      const links = await db.getParentStudents(ctx.user.id);
      const isLinked = links.some((l) => l.studentId === input.childId);
      if (!isLinked)
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Not your child",
        });

      const [mastery, streak, badges, sessions] = await Promise.all([
        db.getStudentMastery(input.childId),
        db.getStudentStreak(input.childId),
        db.getStudentBadges(input.childId),
        db.getStudentSessions(input.childId, 20),
      ]);

      // Get last 7 days of stats
      const endDate = new Date().toISOString().split("T")[0];
      const startDate = new Date(Date.now() - 7 * 86400000)
        .toISOString()
        .split("T")[0];
      const dailyStats = await db.getStudentStatsRange(
        input.childId,
        startDate,
        endDate
      );

      return {
        mastery,
        streak,
        badges,
        sessions,
        dailyStats,
      };
    }),

  // ── Unlink a child ──
  unlinkChild: protectedProcedure
    .input(z.object({ childId: z.number().int().positive() }))
    .mutation(async ({ ctx, input }) => {
      if (ctx.user.userType !== "parent") throw new TRPCError({ code: "FORBIDDEN", message: "Only a linked parent can remove this connection." });
      const links = await db.getParentStudents(ctx.user.id);
      const isLinked = links.some((l) => l.studentId === input.childId);
      if (!isLinked)
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Not linked to this student",
        });

      await db.unlinkParentStudent(ctx.user.id, input.childId);
      return { success: true };
    }),
});

