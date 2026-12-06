import type { ReactNode } from 'react';
import '../styles/globals.css';

export const metadata = {
  title: 'Home Services Admin',
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
