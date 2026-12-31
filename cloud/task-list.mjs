import { publicDevice } from "./devices.mjs";
import { present, taskFilter, followUpStatus } from "./followup.mjs";
import { check } from "./rules.mjs";
import { list, projectKey } from "./store.mjs";
async function loadBoard(user, name, b) {
  const routines = "routines/" + user;

  check(!b.batch || /^\d{13}-[a-f0-9]{24}$/.test(b.batch));
  const scope = b.scope || "";
  check(typeof scope === "string" && scope.length <= 200);
  const routinePlans = [];
  const routineRuns = [];
  const [templates, devices, archived, tasks] = await Promise.all([
    list(routines, 10000),
    list("devices", 10000),
    list("archivedProjects", 10000),
    list(
      "tasks",
      b.batch ? 10000 : 100,
      false,
      b.batch,
      scope,
      taskFilter(user, routinePlans, routineRuns),
    ),
  ]);
  const serialize = (t) => {
    const {
      report,
      planInputs,
      savedCases,
      legacySteps,
      baseInputs,
      scenarios,
      ...task
    } = present(t);
    return {
      ...task,
      followUp: followUpStatus(report),
    };
  };
  return {
    archived,
    user,
    name,
    routines: templates.filter((r) => !scope || projectKey(r) === scope),
    devices: devices.map(publicDevice),
    routinePlans,
    routineRuns: routineRuns.map(serialize),
    tasks: tasks.map(serialize),
  };
}
export const task_list = { list: loadBoard };
