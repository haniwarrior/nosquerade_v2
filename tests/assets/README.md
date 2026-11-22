# Media modal fixtures

`media-portrait.svg` and `media-landscape.svg` are simple original test drawings.

`media-video.mp4` is MDN's CC0 video fixture, downloaded from
https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4
for deterministic local browser tests. It is not included in production builds.

`media-video-portrait.mp4` uses the same CC0 video track with a 90-degree display transform for portrait playback tests (audio omitted).

`media-post.png` is an original 96×64 RGB gradient generated for the NIP-68 repost UI fixture. The test-only server also serves these same bytes at an extensionless URL with image/png. No external image request is required.
