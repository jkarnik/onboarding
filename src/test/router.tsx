// The router that the tests render in. It has the two future flags that src/main.tsx's router has, so a
// test runs on the app's router settings and React Router prints no future-flag warning. Only tests
// import this file.
import { MemoryRouter, type MemoryRouterProps } from 'react-router-dom'

export const ROUTER_FUTURE = { v7_startTransition: true, v7_relativeSplatPath: true }

// A MemoryRouter that takes the props the tests pass it (initialEntries, initialIndex).
export function TestRouter(props: MemoryRouterProps) {
  return <MemoryRouter future={ROUTER_FUTURE} {...props} />
}
