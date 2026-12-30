// Sample visible choices in the disposable planning page. Never select an option.
export async function filterOptions(page) {
  const choices = [];
  const controls = page.locator(
    "button[type=button][aria-haspopup=listbox], [role=combobox][aria-expanded=false],button[type=button]:has([data-icon=chevron-down])",
  );
  const count = Math.min(await controls.count(), 12);
  for (let i = 0; i < count && choices.length < 4; i++) {
    const c = controls.nth(i);
    const label = await c
      .evaluate(
        (e) => {
          if (
            !e.getClientRects().length ||
            e.closest("a,form,[disabled],[aria-disabled=true],[inert]") ||
            e.matches("input,textarea,select,[type=submit]")
          )
            return "";
          return (e.getAttribute("aria-label") || e.innerText || "").trim();
        },
        undefined,
        { timeout: 400 },
      )
      .catch(() => "");
    if (
      !/^(全部|选择|筛选|所有|All |Filter |Select )/i.test(label) ||
      label.length > 40 ||
      /提交|授权|支付|删除|退出|清空|重置|发布|保存|移除|禁用|导出|delete|remove|reset|submit|save|export/i.test(
        label,
      )
    )
      continue;
    try {
      await c.click({ timeout: 650 });
      const visible = page.locator(
        "[role=listbox]:visible [role=option]:visible,[role=option]:visible",
      );
      await visible.first().waitFor({ timeout: 500 });
      const options = await visible.evaluateAll((nodes) =>
        nodes
          .slice(0, 6)
          .map((n) => n.innerText.trim().slice(0, 64))
          .filter(Boolean),
      );
      if (options.length) choices.push({ label, options });
    } catch {
      /* Missing choices remain pending. */
    } finally {
      await page.keyboard.press("Escape").catch(() => {});
    }
    if (await page.locator("[role=listbox]:visible").count()) break;
  }
  return choices;
}
