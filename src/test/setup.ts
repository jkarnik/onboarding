import '@testing-library/jest-dom/vitest'

// jsdom has no layout, so it doesn't implement scrollIntoView. A screen that scrolls something into
// view when it opens gets a no-op here; a test that checks the scroll replaces it with a spy.
Element.prototype.scrollIntoView = () => {}
