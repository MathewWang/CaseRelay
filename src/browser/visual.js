// Pixels are never forwarded directly. Render the coarse layout in an isolated
// empty context. Only numbered references to existing candidates are overlaid.
export async function visualFrame(page, site, labels) {
  if (
    !labels.length ||
    (await page
      .locator(
        "input[type=password]:visible, input[autocomplete=one-time-code]:visible",
      )
      .count())
  )
    return;
  const points = await page.evaluate((labels) => {
    const nodes = [
      ...document.querySelectorAll(
        "h1,h2,h3,[role=heading],nav a,aside a,[role=tab],button,a,input,textarea,select,[role=button],[role=treeitem],[aria-expanded]",
      ),
    ];
    const positions = [];
    for (const el of nodes) {
      const r = el.getBoundingClientRect();
      if (
        !r.width ||
        !r.height ||
        r.bottom < 0 ||
        r.top >= innerHeight ||
        r.left >= innerWidth ||
        r.right < 0
      )
        continue;
      const index = [
        el.getAttribute("aria-label"),
        el.placeholder,
        el.labels?.[0]?.innerText,
        el.innerText,
      ]
        .map((s) => s && labels.indexOf(s.trim()))
        .find((n) => typeof n === "number" && n >= 0);
      if (index === undefined) continue;
      positions.push([
        index + 1,
        Math.round(r.left),
        Math.round(r.top),
        Math.round(r.width),
        Math.round(r.height),
      ]);
      if (positions.length >= 70) break;
    }
    return positions;
  }, labels);
  const shot = await page.screenshot({
    timeout: 3500,
    scale: "css",
    style: `
 *,*::before,*::after {color:transparent!important;-webkit-text-fill-color:transparent!important;text-shadow:none!important;background-image:none!important;mask-image:none!important}
 img,svg,video,canvas,iframe,object,embed,input,textarea,select,[contenteditable] {visibility:hidden!important}
 `,
  });
  const blank = await page.context().browser().newPage();
  try {
    const encoded = await blank.evaluate(
      async ({ input, points, site }) => {
        const img = new Image();
        img.src = "data:image/png;base64," + input;
        await img.decode();
        const small = document.createElement("canvas");
        small.width = 32;
        small.height = 20;
        small.getContext("2d").drawImage(img, 0, 0, 32, 20);
        const canvas = document.createElement("canvas");
        canvas.width = img.width;
        canvas.height = img.height + 32;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(small, 0, 32, img.width, img.height);
        ctx.fillStyle = "#191b38";
        ctx.fillRect(0, 0, img.width, 32);
        ctx.font = "bold 15px sans-serif";
        ctx.fillStyle = "white";
        ctx.fillText(site, 12, 22);
        for (const [n, x, y, w, h] of points) {
          ctx.strokeStyle = "#5b53f6";
          ctx.strokeRect(x, y + 32, w, h);
          ctx.fillStyle = "#3732ba";
          ctx.fillRect(x, y + 32, 26, 19);
          ctx.fillStyle = "white";
          ctx.fillText(String(n), x + 3, y + 47);
        }
        return canvas.toDataURL("image/jpeg", 0.86).split(",")[1];
      },
      { input: shot.toString("base64"), points, site },
    );
    return Buffer.from(encoded, "base64");
  } finally {
    await blank.close();
  }
}
