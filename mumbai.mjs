// The Mumbai demo uses a pre-credit account budget and tighter API throttling.
import { readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
const budget = readFileSync("infra/demo-budget.yaml.inc", "utf8").replaceAll(
  "\r\n",
  "\n",
);
const template = readFileSync("FogRoute-Sydney.yaml", "utf8")
  .replace(
    "  StageName:",
    `  BudgetEmail:
    Type: String
    NoEcho: true
    Description: Account cost alert email (before credits)
  StageName:`,
  )
  .replace("  JourneyStatusTable:", () => budget + "\n  JourneyStatusTable:")
  .replace("ThrottlingRateLimit: 10", "ThrottlingRateLimit: 4");
for (const expected of ["  BudgetEmail:", "  DemoBudget:", "ThrottlingRateLimit: 4"])
  assert(template.includes(expected));
writeFileSync("FogRoute-Mumbai.yaml", template);
console.log("Created FogRoute-Mumbai.yaml");
