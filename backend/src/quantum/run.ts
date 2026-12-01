import { spawn } from "node:child_process";
import { join } from "node:path";
import { backendRoot } from "../config.ts";

function runPython(script: string, timeoutMs: number): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const child = spawn("python3", [join(backendRoot, "worker", script)], {
      cwd: join(backendRoot, "worker"),
      env: process.env,
    });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error(`${script} timed out`));
    }, timeoutMs);
    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      try {
        const parsed = JSON.parse(stdout.trim() || "{}");
        if (code !== 0 && !parsed.recovered && parsed.error) {
          reject(new Error(parsed.error));
          return;
        }
        resolve(parsed);
      } catch {
        reject(new Error(stderr || stdout || `${script} failed`));
      }
    });
  });
}

export function runQuantumSim(): Promise<unknown> {
  return runPython("quantum_worker.py", 120_000);
}

export function runLatticeDemo(): Promise<unknown> {
  return runPython("lattice_demo.py", 60_000);
}
