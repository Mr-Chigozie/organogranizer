import { defineRailway, github, project, service } from "railway/iac";
// This repository manages only its own resources in the environment. Other
// repositories export their own partial name.
// See https://docs.railway.com/infrastructure-as-code#multi-repo-projects
export const partial = "organogranizer";
export default defineRailway(() => {
  const organogranizer = service("organogranizer", {
    source: github("Mr-Chigozie/organogranizer", { branch: "main", checkSuites: false }),
    build: { buildEnvironment: "V3", builder: "RAILPACK" },
    start: "npm start",
    healthcheck: "/api/health",
    healthcheckTimeout: 120,
    preDeploy: "npm run migrate",
    replicas: { "iad": 1 },
  });

  return project("ingenious-spontaneity", {
    variables: { managed: false },
    resources: [organogranizer],
  });
});
