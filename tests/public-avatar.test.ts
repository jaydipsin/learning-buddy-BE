import assert from "node:assert/strict";
import { test } from "node:test";
import { publicAvatar } from "../src/utils/public-avatar.js";

test("player avatars expose only the five bundled moods and trusted Google photos", () => {
  for (const mood of ["happy", "naughty", "surprised", "sad", "angry"]) {
    const path = `/assets/avatars/${mood}.webp`;
    assert.equal(publicAvatar(path), path);
  }
  const photo = "https://lh3.googleusercontent.com/a/photo=s96-c";
  assert.equal(publicAvatar(photo), photo);
  for (const value of [undefined, "🦊", "/assets/avatars/other.webp", "/assets/avatars/../happy.webp",
    "https://example.org/photo.png", "//example.org/avatar", "data:image/png;base64,abc"]) {
    assert.equal(publicAvatar(value), "");
  }
});
