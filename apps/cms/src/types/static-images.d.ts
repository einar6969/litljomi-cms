// The types of image imports (`import image from './x.png'`: `src`, `width`, `height`). Next.js
// references them from next-env.d.ts, which it writes on `next dev` and `next build` and git ignores,
// so a typecheck without a build (CI) needs them named here.
/// <reference types="next/image-types/global" />
