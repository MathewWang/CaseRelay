export function discoveryItem(
  task: {
    routineId?: string;
    sites: string[];
    pr?: number;
    dataPlan?: string;
    readOnlyBlind?: boolean;
  },
  item: { name: string; expected?: string },
): boolean;
