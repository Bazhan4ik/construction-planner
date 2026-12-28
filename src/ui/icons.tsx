import type { ReactNode } from 'react';
import type { ToolId } from '../model/catalog.ts';

const Icon = ({ children }: { children: ReactNode }) => (
  <svg
    viewBox="0 0 24 24"
    width="22"
    height="22"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.7"
    strokeLinejoin="round"
    strokeLinecap="round"
    aria-hidden="true"
  >
    {children}
  </svg>
);

export const TOOL_ICONS: Record<ToolId, ReactNode> = {
  window: (
    <Icon>
      <path d="M5 4h14v15H5zM12 4v15M5 11.5h14M3.5 21h17" />
    </Icon>
  ),
  door: (
    <Icon>
      <path d="M7 3h10v18H7zM4 21h16M14 12v1.5" />
    </Icon>
  ),
  entry: (
    <Icon>
      <path d="M3 3h18v18H3zM8 7.5h8V21M8 21V7.5M3 7.5h18M13.5 14v1.5" />
    </Icon>
  ),
  patio: (
    <Icon>
      <path d="M3 4h18v16H3zM12 4v16M9.5 11v3M14.5 11v3" />
    </Icon>
  ),
  garage: (
    <Icon>
      <path d="M3 21V8l9-5 9 5v13M6.5 21V11h11v10M6.5 14.3h11M6.5 17.6h11" />
    </Icon>
  ),
  skylight: (
    <Icon>
      <path d="M2 17 9 6h13l-7 11zM8.5 14l3-5h5.500l-3 5zM12.7 14l3-5" />
    </Icon>
  ),
  vent: (
    <Icon>
      <path d="M5 5h14v14H5zM8 9h8M8 12h8M8 15h8" />
    </Icon>
  ),
  lamp: (
    <Icon>
      <path d="M4 3v7M4 6h7a3 3 0 0 1 3 3v1M8.500 14.500a5.500 4.500 0 0 1 11 0zM11.500 18l-.8 2M14 18v2.500M16.500 18l.8 2" />
    </Icon>
  ),
  downspout: (
    <Icon>
      <path d="M3 4h18M4 4v3h16V4M10 7v11M14 7v9.500M14 16.500l4 2.500M10 18l6 3.500" />
    </Icon>
  ),
  steps: (
    <Icon>
      <path d="M3 20h18v-4h-5v-4h-5V8H3zM6 8V3M6 3h5v5" />
    </Icon>
  ),
};
export const UndoIcon = () => (
  <Icon>
    <path d="M8 5 4 9l4 4M4 9h10a5.500 5.500 0 0 1 0 11h-3" />
  </Icon>
);
export const RedoIcon = () => (
  <Icon>
    <path d="m16 5 4 4-4 4M20 9H10a5.500 5.500 0 0 0 0 11h3" />
  </Icon>
);
