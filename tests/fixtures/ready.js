export function waitForServer(server) {
  server.stderr.pipe(process.stderr);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      server.kill();
      reject(Error("CaseRelay 启动超时"));
    }, 10000);
    const failed = (code) => {
      clearTimeout(timer);
      reject(Error("CaseRelay 启动失败 " + code));
    };
    server.once("exit", failed);
    server.stdout.once("data", () => {
      clearTimeout(timer);
      server.off("exit", failed);
      resolve();
    });
  });
}
