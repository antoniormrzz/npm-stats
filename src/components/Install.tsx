import { CheckIcon } from "@heroicons/react/20/solid";
import { Square2StackIcon } from "@heroicons/react/24/outline";
import { useEffect, useState } from "react";
import {
  installCommand,
  executables,
  type Manifest,
  type Manager,
  type Location,
} from "../domain/packages";

export default function Install({
  name,
  bin,
}: {
  name: string;
  bin?: Manifest["bin"];
}) {
  const [manager, setManager] = useState<Manager>("npm");
  const cli = executables(name, bin);
  const [binary, setBinary] = useState(cli.inferred || cli.names[0]);
  const [location, setLocation] = useState<Location>("dependency");
  const [remove, setRemove] = useState(false);
  const [workspace, setWorkspace] = useState(false);
  const [ready, setReady] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => {
    try {
      const saved = JSON.parse(
        localStorage.getItem("packageManager") || "null",
      );
      if (["npm", "yarn", "pnpm", "bun", "deno"].includes(saved))
        setManager(saved);
    } catch {
      /* Storage is optional. */
    }
    setReady(true);
  }, []);
  const command = ready
    ? installCommand(
        name,
        manager,
        manager === "deno" && location === "global" ? "dependency" : location,
        remove,
        workspace && manager !== "bun" && manager !== "deno",
      )
    : "npm install " + name;
  const runCommand =
    cli.inferred === binary
      ? "npx " + name
      : "npx --package=" + name + " -- " + binary;
  const [copied, setCopied] = useState("");
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(""), 1800);
    return () => clearTimeout(timer);
  }, [copied]);
  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(value);
      setMessage("Copied to clipboard!");
    } catch {
      setMessage("Select the command to copy it manually.");
    }
  }
  return (
    <section className="panel install">
      <h2>Install instructions</h2>
      <div className="controls">
        <label>
          Package manager
          <select
            value={manager}
            onChange={(e) => {
              const value = e.target.value as Manager;
              setManager(value);
              if (value === "deno" && location === "global")
                setLocation("dependency");
              if (value === "deno" || value === "bun") setWorkspace(false);
              try {
                localStorage.setItem("packageManager", JSON.stringify(value));
              } catch {
                /* Optional persistence. */
              }
            }}
          >
            <option>npm</option>
            <option>yarn</option>
            <option>pnpm</option>
            <option>bun</option>
            <option>deno</option>
          </select>
        </label>
        <label>
          Location
          <select
            value={location}
            onChange={(e) => {
              const value = e.target.value as Location;
              setLocation(value);
              if (value === "global") setWorkspace(false);
            }}
          >
            <option value="dependency">Dependency</option>
            <option value="devDependency">Dev dependency</option>
            {manager !== "deno" && <option value="global">Global</option>}
          </select>
        </label>
      </div>
      <div className="checks">
        <label>
          <input
            type="checkbox"
            checked={remove}
            onChange={(e) => setRemove(e.target.checked)}
          />{" "}
          Remove
        </label>
        <label>
          <input
            type="checkbox"
            disabled={
              location === "global" || manager === "deno" || manager === "bun"
            }
            checked={workspace}
            onChange={(e) => setWorkspace(e.target.checked)}
          />{" "}
          Workspace
        </label>
      </div>
      <div className="command">
        <code>$ {command}</code>
        <button
          className="icon-action"
          type="button"
          title="Copy command"
          aria-label="Copy command"
          onClick={() => copy(command)}
        >
          {copied === command ? (
            <CheckIcon />
          ) : (
            <Square2StackIcon strokeWidth={2} />
          )}
        </button>
      </div>
      {cli.names.length > 0 && (
        <div className="cli-command">
          <p>Package supports npx</p>
          {cli.names.length > 1 && (
            <label>
              Executable
              <select
                value={binary}
                onChange={(e) => setBinary(e.target.value)}
              >
                {cli.names.map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </label>
          )}
          <div className="command">
            <code>{runCommand}</code>
            <button
              onClick={() => copy(runCommand)}
              className="icon-action"
              title="Copy run command"
              aria-label="Copy run command"
            >
              {copied === runCommand ? (
                <CheckIcon />
              ) : (
                <Square2StackIcon strokeWidth={2} />
              )}
            </button>
          </div>
        </div>
      )}
      <span
        role="status"
        className={message.startsWith("Select") ? undefined : "copy-feedback"}
      >
        {message}
      </span>
    </section>
  );
}
