import test from "node:test";
import assert from "node:assert/strict";
import { validateFeedback } from "../src/feedback.js";

test("accepts a valid payload and trims text", () => {
	const { value, error } = validateFeedback({ app: "ios", rating: 4, text: "  great  ", recordings_count: 3, source: "auto_prompt" });
	assert.equal(error, undefined);
	assert.equal(value.text, "great");
	assert.equal(value.rating, 4);
});
test("rejects bad app and rating", () => {
	assert.ok(validateFeedback({ app: "web", rating: 3 }).error);
	assert.ok(validateFeedback({ app: "mac", rating: 0 }).error);
	assert.ok(validateFeedback({ app: "mac", rating: 6 }).error);
	assert.ok(validateFeedback({ app: "mac", rating: 2.5 }).error);
	assert.ok(validateFeedback(null).error);
});
test("caps text at 1000 chars and drops unknown source", () => {
	const { value } = validateFeedback({ app: "mac", rating: 5, text: "x".repeat(5000), source: "evil" });
	assert.equal(value.text.length, 1000);
	assert.equal(value.source, null);
});
