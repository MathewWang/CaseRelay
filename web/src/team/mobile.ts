import { shallowRef } from "vue";
export const mobileSites = ["ios", "android"] as const;
export type Platform = (typeof mobileSites)[number];
export const platformName = (site: string) =>
  ({ ios: "iOS", android: "Android", web: "Web", admin: "运营后台" })[site] ||
  site;
export const isMobile = (site: string) => site === "ios" || site === "android";
export type Phone = {
  id: string;
  name: string;
  kind: "device" | "simulator" | "emulator";
  ready?: boolean;
};
export type Target = Phone & { app: string };
export type Targets = Partial<Record<Platform, Target>>;
export type MobileRequest = {
  projectId: string;
  device: string;
  source: string;
  version: string;
  sites: Platform[];
};
export type Missing = {
  site: Platform;
  name: string;
  physical: boolean;
  alternatives: Phone[];
};
export type Probe = (
  choices: Partial<Record<Platform, string>>,
) => Promise<
  { ticket: string; missing?: never } | { missing: Missing; ticket?: never }
>;
export const promptDevice = shallowRef<{
  missing: Missing;
  probe: Probe;
  done: (ticket?: string) => void;
}>();
export async function prepareMobile(probe: Probe) {
  const result = await probe({});
  if (!result.missing) return result.ticket;
  if (promptDevice.value) throw Error("请先完成当前设备选择");
  const missing = result.missing;
  return new Promise<string>((resolve, reject) => {
    promptDevice.value = {
      missing,
      probe,
      done(ticket) {
        promptDevice.value = undefined;
        if (ticket) resolve(ticket);
        else reject(Error("已取消本次启动，用例仍保留"));
      },
    };
  });
}
