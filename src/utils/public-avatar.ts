// Only share known app assets and the existing trusted Google profile photos.
const moodAvatars = new Set(["happy", "naughty", "surprised", "sad", "angry"]
  .map(mood => `/assets/avatars/${mood}.webp`));

export function publicAvatar(avatar?: string) {
  if (!avatar) return "";
  return moodAvatars.has(avatar) || /^https:\/\/lh3\.googleusercontent\.com\/[\w./=-]+$/.test(avatar)
    ? avatar : "";
}
