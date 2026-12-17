import assert from "node:assert/strict";
import {createHash} from "node:crypto";

const privateGroupDigest = "c63133c53c58d8edc5d3cbbb1e6ef43c295bdcfadb71562a35c95422d967357f";

// This checks the empty holding group only. The workflow must never assign a
// build or add a tester. After upload, repeat the privacy checks manually
// before assignment and use the one intended tester's verified email only.
export async function assertPrivateExternalHoldingGroup(groups, read) {
  const matches = groups.filter(row => typeof row.id === "string" && createHash("sha256").update(row.id).digest("hex") === privateGroupDigest);
  assert.equal(matches.length, 1, "Expected one dedicated private group for external testing");
  const a = matches[0].attributes;
  assert.equal(a?.isInternalGroup, false);
  assert.equal(a?.publicLinkEnabled, false, "The dedicated external group must have public links disabled");
  assert.ok([false, null, undefined].includes(a.hasAccessToAllBuilds), "External group cannot get automatic builds");
  const path = "/v1/betaGroups/" + encodeURIComponent(matches[0].id);
  for (const resource of ["betaTesters", "builds"]) {
    const page = await read(path + "/" + resource + "?limit=1");
    assert.ok(Array.isArray(page?.data) && !page.links?.next && page.data.length === 0,
      "The dedicated external group must remain empty before the approved upload");
  }
}
