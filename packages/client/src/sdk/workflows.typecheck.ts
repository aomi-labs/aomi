import type { Aomi, ScheduleSaved } from "../index";

async function check({ workflows }: Aomi) {
  const { schedules } = workflows;
  const body = { version: 3, inputs: {}, trigger_at: 2_000_000_000 };
  const saved: ScheduleSaved = await schedules.create("wf", body);
  const { id, schedule_version } = await schedules.get(saved.id);
  const edited = await schedules.create("wf", {
    ...body,
    schedule_id: id,
    schedule_version,
  });
  const version: number = edited.schedule_version;
  // @ts-expect-error editing needs the version the caller saw
  await schedules.create("wf", { ...body, schedule_id: id });
  // @ts-expect-error a schedule version needs a schedule ID
  await schedules.create("wf", { ...body, schedule_version: version });
}
void check;
