import { shallowRef } from "vue";

type Confirmation = {
  title: string;
  message: string;
  action: string;
  subject?: string;
  items?: string[];
  hint?: string;
};

export const confirmation = shallowRef<
  Confirmation & {
    resolve: (accepted: boolean) => void;
  }
>();

export function confirmAction(options: Confirmation): Promise<boolean> {
  if (confirmation.value) return Promise.resolve(false);
  return new Promise((resolve) => {
    confirmation.value = { ...options, resolve };
  });
}
