import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const heartbeat = setInterval(() => {}, 1000);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const base = process.env.LOAN_CAMUNDA_REST_URL || "http://127.0.0.1:8088";
const form = new FormData();
form.append(
  "resources",
  new Blob(
    [fs.readFileSync(path.join(root, "workflow/loan-origination.bpmn"))],
    { type: "application/xml" },
  ),
  "loan-origination.bpmn",
);
try {
  const response = await fetch(`${base}/v2/deployments`, {
    method: "POST",
    body: form,
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok)
    throw new Error(
      `BPMN deployment failed with HTTP ${response.status}. No process instance was started.`,
    );
  const result = await response.json();
  const definitions =
    result.processes ||
    result.processDefinitions ||
    result.deployments?.map((item) => item.processDefinition).filter(Boolean) ||
    [];
  const definition = definitions.find(
    (item) =>
      item.processDefinitionId === "loan-origination" ||
      item.bpmnProcessId === "loan-origination",
  );
  const version = definition?.processDefinitionVersion ?? definition?.version;
  if (!Number.isInteger(version) || version < 1)
    throw new Error(
      "Deployment succeeded, but the process version could not be read. Inspect the deployment and set LOAN_WORKFLOW_VERSION explicitly before starting the backend.",
    );
  fs.mkdirSync(path.join(root, ".local"), { recursive: true });
  fs.writeFileSync(
    path.join(root, ".local/workflow.env"),
    `LOAN_WORKFLOW_VERSION=${version}\n`,
  );
  console.log(
    `Deployed loan-origination version ${version}. Start-Backend.ps1 will use this exact version.`,
  );
  console.log(
    "No loan process instance was started by deployment. Existing database and Camunda volumes were preserved.",
  );
} finally {
  clearInterval(heartbeat);
}
