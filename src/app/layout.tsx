import type { Metadata, Viewport } from 'next';
import '@fontsource-variable/manrope';
import '@fontsource-variable/space-grotesk';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'Auctionly — Live player auctions', template: '%s | Auctionly' },
  description:
    'Create an auction room, set team budgets, and run your live player auction in person and online.',
};

export const viewport: Viewport = { colorScheme: 'dark', themeColor: '#080e18' };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <a className="skip-link" href="#main">
          Skip to main content
        </a>
        {children}
      </body>
    </html>
  );
}
