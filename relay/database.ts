// Use D1's clock for both granting access and deleting expired sessions.
export const NOW_MS = "CAST(round(unixepoch('subsec') * 1000) AS INTEGER)"
