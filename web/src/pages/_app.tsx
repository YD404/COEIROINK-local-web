import React, { useEffect } from 'react';
import Head from 'next/head';
import type { AppProps } from 'next/app';
// 部品と同じ '@mui/material' から読む。'@mui/material/styles' から読むと Next では別のモジュールに解決され、
// テーマの defaultProps が部品に届かない
import { CssBaseline, ThemeProvider } from '@mui/material';
import { theme } from '../theme/materialTheme';

export default function MyApp({ Component, pageProps }: AppProps) {
  useEffect(() => {
    // https または localhost のときだけ有効（http のLAN接続では登録されない）
    if ('serviceWorker' in navigator && process.env.NODE_ENV === 'production') {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }
  }, []);

  return (
    <>
      <Head>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>COEIROINK ローカルWeb</title>
      </Head>
      <ThemeProvider theme={theme}>
        <CssBaseline />
        <Component {...pageProps} />
      </ThemeProvider>
    </>
  );
}
