import { useEffect, useState } from "react";
import {
  installCommand,
  type Manager,
  type Location,
} from "../domain/packages";

export default function Install({ name }: { name: string }) {
  const [manager, setManager] = useState<Manager>("npm");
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
      if (["npm", "yarn", "pnpm"].includes(saved)) setManager(saved);
    } catch {
      /* Storage is optional. */
    }
    setReady(true);
  }, []);
  const command = ready
    ? installCommand(name, manager, location, remove, workspace)
    : "npm install " + name;
  async function copy() {
    try {
      await navigator.clipboard.writeText(command);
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
            <option value="global">Global</option>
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
            disabled={location === "global"}
            checked={workspace}
            onChange={(e) => setWorkspace(e.target.checked)}
          />{" "}
          Workspace
        </label>
      </div>
      <div className="command">
        <code>$ {command}</code>
        <button type="button" onClick={copy}>
          Copy
        </button>
      </div>
      <span role="status">{message}</span>
    </section>
  );
}
