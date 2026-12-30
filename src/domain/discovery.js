export function discoveryItem(task, item) {
  return (
    !!task.routineId &&
    !task.readOnlyBlind &&
    !task.pr &&
    !task.dataPlan &&
    task.sites?.includes("web") &&
    /^\[P[01]\] Web 发现页角色(内容|列表)加载$/.test(item.name) &&
    /详情/.test(item.expected || "")
  );
}
