import { isMathCoolEnabled } from "../../shared/mathCoolRelease.js";
import { MISSION_DEFINITIONS, type MissionOverview, type MissionSummary } from "../../shared/missions.js";
import { listMissionRuns } from "./store.js";
import { missionReadiness, summarizeMission } from "./engine.js";

export async function getMissionOverview(studentId: number, includeActiveRunIds = true): Promise<MissionOverview> {
  const runs = await listMissionRuns(studentId);
  return {
    ...(isMathCoolEnabled(process.env) ? { mathCool: true } : {}),
    missions: MISSION_DEFINITIONS.map(mission => {
      const matching = runs.filter(run => run.missionId === mission.id);
      const summaries = matching.map(summarizeMission).filter((summary): summary is MissionSummary => summary !== null)
        .sort((a, b) => Date.parse(b.completedAt) - Date.parse(a.completedAt));
      return {
        ...mission,
        activeRunId: includeActiveRunIds ? matching.find(run => run.status === "in_progress")?.id ?? null : null,
        latest: summaries[0] ?? null,
        readiness: missionReadiness(summaries),
      };
    }),
  };
}
