import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

const html = await readFile(
  new URL("../app/src/main/assets/www/index.html", import.meta.url),
  "utf8",
);
const helper = html.match(
  /function equalShares\(amount,employeeIds\)\{[\s\S]*?\n\}/,
);

if (!helper) {
  throw new Error("Could not find the finance equal-share helper in index.html.");
}

const equalShares = runInNewContext(`${helper[0]}\nequalShares`);
const normalize = (value) => JSON.parse(JSON.stringify(value));

test("group allocation divides a whole amount evenly", () => {
  assert.deepEqual(
    normalize(equalShares(10000, ["employee-a", "employee-b"])),
    [
      { employee: "employee-a", amount: 5000 },
      { employee: "employee-b", amount: 5000 },
    ],
  );
});

test("group allocation preserves the total to the nearest paisa", () => {
  const shares = normalize(
    equalShares(100, ["employee-a", "employee-b", "employee-c"]),
  );

  assert.deepEqual(shares.map((share) => share.amount), [33.34, 33.33, 33.33]);
  assert.equal(shares.reduce((total, share) => total + share.amount, 0), 100);
});
