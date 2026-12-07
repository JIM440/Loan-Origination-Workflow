import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const heartbeat = setInterval(() => {}, 1000);
const local = path.join(root, ".local");
fs.mkdirSync(local, { recursive: true });
const accountPath = path.join(local, "staff-accounts.json");
const password = () => crypto.randomBytes(24).toString("base64url");
const accounts = fs.existsSync(accountPath)
  ? JSON.parse(fs.readFileSync(accountPath, "utf8"))
  : {
      adminPassword: password(),
      users: [
        {
          username: "officer.buea",
          firstName: "Nadia",
          lastName: "Mbarga",
          role: "LOAN_OFFICER",
          branch: "Buea Branch",
          password: password(),
        },
        {
          username: "manager.buea",
          firstName: "Emmanuel",
          lastName: "Nfor",
          role: "BRANCH_MANAGER",
          branch: "Buea Branch",
          password: password(),
        },
        {
          username: "auditor",
          firstName: "Claire",
          lastName: "Mbah",
          role: "AUDITOR",
          branch: "All branches",
          password: password(),
        },
        {
          username: "officer.douala",
          firstName: "Cédric",
          lastName: "Fotso",
          role: "LOAN_OFFICER",
          branch: "Douala Branch",
          password: password(),
        },
        {
          username: "manager.douala",
          firstName: "Patricia",
          lastName: "Ngole",
          role: "BRANCH_MANAGER",
          branch: "Douala Branch",
          password: password(),
        },
      ],
    };
fs.writeFileSync(accountPath, JSON.stringify(accounts, null, 2), {
  mode: 0o600,
});
const envPath = path.join(local, "keycloak.env");
fs.writeFileSync(
  envPath,
  `KEYCLOAK_ADMIN_PASSWORD=${accounts.adminPassword}\n`,
  { mode: 0o600 },
);
const docker = spawnSync(
  "docker",
  [
    "compose",
    "--progress",
    "quiet",
    "--env-file",
    envPath,
    "-f",
    path.join(root, "infrastructure/keycloak/compose.yaml"),
    "up",
    "-d",
  ],
  { stdio: "inherit" },
);
if (docker.status !== 0) process.exit(docker.status || 1);
const base = `http://127.0.0.1:${process.env.LOAN_KEYCLOAK_PORT || "8180"}`;
let ready = false;
for (let attempt = 0; attempt < 150; attempt++) {
  try {
    if (
      (
        await fetch(
          `${base}/realms/loan-origination/.well-known/openid-configuration`,
        )
      ).ok
    ) {
      ready = true;
      break;
    }
  } catch {
    /* Container is starting. */
  }
  await new Promise((resolve) => setTimeout(resolve, 2000));
}
if (!ready)
  throw new Error(
    "Keycloak did not become ready. The database and Camunda volumes were not changed.",
  );
const login = await fetch(
  `${base}/realms/master/protocol/openid-connect/token`,
  {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "password",
      client_id: "admin-cli",
      username: "loan-local-admin",
      password: accounts.adminPassword,
    }),
  },
);
if (!login.ok)
  throw new Error(
    "Local Keycloak administration failed. Existing credentials have been preserved.",
  );
const token = (await login.json()).access_token;
async function admin(endpoint, method = "GET", body) {
  const response = await fetch(
    `${base}/admin/realms/loan-origination${endpoint}`,
    {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    },
  );
  if (!response.ok)
    throw new Error(
      `Keycloak provisioning failed (${response.status}) at ${endpoint.split("?")[0]}. No credentials were logged.`,
    );
  return response.status === 204 || response.status === 201
    ? undefined
    : response.json();
}
const profile = await admin("/users/profile");
if (!profile.attributes.some((attribute) => attribute.name === "branch"))
  profile.attributes.push({
    name: "branch",
    displayName: "Authorized branch",
    permissions: { view: ["admin", "user"], edit: ["admin"] },
    validations: { length: { min: 1, max: 100 } },
  });
await admin("/users/profile", "PUT", profile);
const client = (await admin("/clients?clientId=loan-origination-frontend"))[0];
// Optional isolated development origin; defaults retain the checked-in local allowlist.
if (process.env.LOAN_FRONTEND_ORIGIN) {
  const origin = new URL(process.env.LOAN_FRONTEND_ORIGIN);
  if (
    origin.protocol !== "http:" ||
    !["127.0.0.1", "localhost"].includes(origin.hostname) ||
    origin.username ||
    origin.password ||
    origin.pathname !== "/" ||
    origin.search ||
    origin.hash
  )
    throw new Error("LOAN_FRONTEND_ORIGIN must be a local HTTP origin.");
  const redirect = `${origin.origin}/*`;
  client.redirectUris = [
    ...new Set([...(client.redirectUris || []), redirect]),
  ];
  client.webOrigins = [
    ...new Set([...(client.webOrigins || []), origin.origin]),
  ];
  client.attributes = {
    ...client.attributes,
    "post.logout.redirect.uris": [
      ...new Set([
        ...(client.attributes?.["post.logout.redirect.uris"] || "")
          .split("##")
          .filter(Boolean),
        redirect,
      ]),
    ].join("##"),
  };
  await admin(`/clients/${client.id}`, "PUT", client);
}
const basicScope = (await admin("/client-scopes")).find(
  (scope) => scope.name === "basic",
);
if (basicScope)
  await admin(
    `/clients/${client.id}/default-client-scopes/${basicScope.id}`,
    "PUT",
  );
for (const user of accounts.users) {
  const found = await admin(
    `/users?username=${encodeURIComponent(user.username)}&exact=true`,
  );
  let id = found[0]?.id;
  if (!id) {
    await admin("/users", "POST", {
      username: user.username,
      firstName: user.firstName,
      lastName: user.lastName,
      email: `${user.username}@staff.invalid`,
      emailVerified: true,
      enabled: true,
      attributes: { branch: [user.branch] },
      credentials: [
        { type: "password", value: user.password, temporary: false },
      ],
    });
    id = (
      await admin(
        `/users?username=${encodeURIComponent(user.username)}&exact=true`,
      )
    )[0].id;
  } else {
    await admin(`/users/${id}`, "PUT", {
      username: user.username,
      firstName: user.firstName,
      lastName: user.lastName,
      email: `${user.username}@staff.invalid`,
      emailVerified: true,
      enabled: true,
      attributes: { branch: [user.branch] },
    });
  }
  const role = await admin(`/roles/${user.role}`);
  await admin(`/users/${id}/role-mappings/realm`, "POST", [role]);
}
console.log(`Keycloak is ready at ${base}.`);
console.log(
  "Local-only staff credentials are in .local/staff-accounts.json (ignored by Git); no passwords were printed.",
);
clearInterval(heartbeat);
