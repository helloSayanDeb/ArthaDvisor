'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Suspense, useState } from 'react';
import { ComparisonTray } from '@/components/ComparisonTray';
import { ComparisonProvider } from '@/lib/comparisonContext';
import { SchemeContextProvider, SchemeUrlHydrator } from '@/lib/schemeContext';
import { ThemeProvider } from '@/lib/themeContext';

export function Providers({ children }: { children: React.ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 5 * 60 * 1000,
            retry: 1,
          },
        },
      }),
  );
  return (
    <ThemeProvider>
      <QueryClientProvider client={client}>
        <SchemeContextProvider>
          <Suspense fallback={null}>
            <SchemeUrlHydrator />
          </Suspense>
          <ComparisonProvider>
            {children}
            <ComparisonTray />
          </ComparisonProvider>
        </SchemeContextProvider>
      </QueryClientProvider>
    </ThemeProvider>
  );
}
