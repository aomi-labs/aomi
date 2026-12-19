import type { Aomi, Build, Thread, CommitHandle } from "../index";

function check(
  client: Aomi,
  build: Build,
  thread: Thread,
  commit: CommitHandle,
) {
  void client.builds.get(build.id);
  void client.thread(thread.id);
  void client.commits.get(commit.ref);
  // @ts-expect-error a thread cannot be used as a Build id
  void client.builds.get(thread.id);
  // @ts-expect-error a Build cannot be used as a commit ref
  void client.commits.get(build.id);
  // @ts-expect-error a commit cannot be used as a thread id
  void client.thread(commit.ref);
  // @ts-expect-error payment authorization requires a ceiling
  void build.retrieve({ payment: { method: "credits" } });
  // @ts-expect-error execution has no ambient evidence input
  void client.run({ code: "return 1", mode: "execute", evidence: {} });
}
void check;
