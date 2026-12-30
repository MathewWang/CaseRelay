import { attachPairing } from "./pairing.js";
import fs from "node:fs";
import Fastify from "fastify";
import { fileURLToPath } from "node:url";
import { assert } from "./domain/validation.js";
const dist = fileURLToPath(new URL("../dist/", import.meta.url));
const fixture = fileURLToPath(new URL("../web/fixture.html", import.meta.url));
export function createHttp({
  base,
  dir,
  store,
  routes,
  dispatch,
  origin,
  consent,
}) {
  const app = Fastify({ bodyLimit: 262144, exposeHeadRoutes: false });
  app.setErrorHandler((err, req, res) =>
    res.code(400).send({ error: err.message }),
  );
  app.addHook("onRequest", async (req, res) => {
    res.header("Cache-Control", "no-store");
    res.header("X-Frame-Options", "DENY");
    res.header("Cross-Origin-Resource-Policy", "same-origin");
  });
  attachPairing(app, { base, dir, origin, consent });
  for (const [url, handler] of Object.entries(routes)) {
    app.post(
      url,
      url === "/feedback" ? { bodyLimit: 4300000 } : {},
      async (req) => {
        assert(
          req.body && typeof req.body === "object" && !Array.isArray(req.body),
        );
        return dispatch(handler, req.body);
      },
    );
  }
  app.get("/*", async (req, res) => {
    const url = req.url.split("?")[0];
    let f = new Map([
      ["/", dist + "index.html"],
      ["/admin", fixture],
      ["/web", fixture],
    ]).get(url);
    if (
      /^\/assets\/[a-zA-Z0-9_-]+\.(css|js)$/.test(url) &&
      fs.existsSync(dist + url)
    )
      f = dist + url;
    if (/^\/\d+-\d+\.png$/.test(url)) {
      const id =
        new URL(req.url, base).searchParams.get("project") || "default";
      const project = store.projects.find((p) => p.id === id);
      if (
        project?.runs.some(
          (r) =>
            r.results.some((c) => c.shot === url.slice(1)) ||
            r.cases?.some((g) =>
              g.attempts.some((a) =>
                [...a.setup, ...a.results].some((c) => c.shot === url.slice(1)),
              ),
            ),
        )
      )
        f = dir + url;
    }
    assert(f);
    res.type(
      f.endsWith(".css")
        ? "text/css; charset=utf-8"
        : f.endsWith(".png")
          ? "image/png"
          : f.endsWith(".js")
            ? "text/javascript; charset=utf-8"
            : "text/html; charset=utf-8",
    );
    return fs.readFileSync(f);
  });
  return app;
}
