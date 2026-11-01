// The part of the `jsdom` module the editor tests use. The repo has no @types/jsdom.
declare module 'jsdom' {
  export class JSDOM {
    constructor(
      html: string,
      options?: { runScripts?: 'dangerously'; url?: string; pretendToBeVisual?: boolean },
    )
    readonly window: Window & typeof globalThis
  }
}
