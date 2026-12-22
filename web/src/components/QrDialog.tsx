import React, { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Stack,
  Typography,
} from '@mui/material';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import CheckIcon from '@mui/icons-material/Check';
import QrCode2Icon from '@mui/icons-material/QrCode2';
import { fetchServerInfo, QR_CODE_URL } from '../lib/api';
import { m3Colors, shapeScale } from '../theme/materialTheme';

interface Props {
  open: boolean;
  onClose: () => void;
}

export const QrDialog: React.FC<Props> = React.memo(({ open, onClose }) => {
  const [mobileUrl, setMobileUrl] = useState<string>('');
  const [ipUrl, setIpUrl] = useState<string>('');
  const [mdnsConflict, setMdnsConflict] = useState(false);
  const [mdnsHost, setMdnsHost] = useState('');
  const [copied, setCopied] = useState(false);
  const [qrFailed, setQrFailed] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!open) return;
    setQrFailed(false);
    setCopied(false);

    const controller = new AbortController();
    fetchServerInfo(controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        if (data.mobileUrl) {
          setMobileUrl(data.mobileUrl);
        }
        setIpUrl(data.ipUrl || '');
        setMdnsConflict(Boolean(data.mdnsConflict));
        setMdnsHost(data.mdnsHost || '');
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          // 取得できない場合は現在のオリジンで代替する
          setMobileUrl(window.location.origin);
          setIpUrl('');
          setMdnsConflict(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, [open]);

  useEffect(
    () => () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    },
    [],
  );

  const handleCopy = async () => {
    if (!mobileUrl) return;
    try {
      await navigator.clipboard.writeText(mobileUrl);
      setCopied(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      // コピー失敗時は何もしない
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      maxWidth="xs"
      fullWidth
      slotProps={{
        paper: {
          sx: {
            borderRadius: `${shapeScale.extraLarge}px`,
            backgroundColor: m3Colors.surfaceContainerHigh,
            color: m3Colors.onSurface,
            p: 1,
          },
        },
      }}
    >
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <QrCode2Icon sx={{ color: m3Colors.primary }} />
        <Typography variant="titleLarge" component="span">
          スマホで操作する
        </Typography>
      </DialogTitle>

      <DialogContent sx={{ textAlign: 'center', py: 1 }}>
        <Stack spacing={2} sx={{ alignItems: 'center' }}>
          {!qrFailed && (
            <Box
              component="img"
              src={QR_CODE_URL}
              alt="スマートフォン接続用QRコード"
              onError={() => setQrFailed(true)}
              sx={{
                width: 200,
                height: 200,
                borderRadius: `${shapeScale.medium}px`,
                // QRコード読み取り用の白背景（ダーク配色時も視認性を保つため固定）
                backgroundColor: '#ffffff',
                border: `1px solid ${m3Colors.outlineVariant}`,
                p: 1.5,
              }}
            />
          )}

          <Stack spacing={0.5} sx={{ width: '100%' }}>
            <Typography variant="bodyMedium" sx={{ color: m3Colors.onSurfaceVariant }}>
              {qrFailed
                ? '同じWi-Fiに接続した端末から下のURLを開いてください'
                : 'アクセスしたい端末のカメラで読み取るか、URLを入力してください'}
            </Typography>

            {mobileUrl && (
              <Stack
                direction="row"
                spacing={1}
                sx={{
                  alignItems: 'center',
                  justifyContent: 'center',
                  mt: 1,
                  p: 1,
                  borderRadius: `${shapeScale.medium}px`,
                  backgroundColor: m3Colors.surfaceContainerHighest,
                }}
              >
                <Typography
                  variant="labelLarge"
                  sx={{
                    fontFamily: 'monospace',
                    color: m3Colors.onSurface,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {mobileUrl}
                </Typography>
                <Button
                  size="small"
                  variant="text"
                  startIcon={copied ? <CheckIcon fontSize="small" /> : <ContentCopyIcon fontSize="small" />}
                  onClick={handleCopy}
                  sx={{ minWidth: 'auto', px: 1, flexShrink: 0 }}
                >
                  {copied ? 'コピー済' : 'コピー'}
                </Button>
              </Stack>
            )}

            {mdnsConflict && (
              <Alert severity="warning" sx={{ textAlign: 'left', mt: 1 }}>
                {`${mdnsHost || 'coeiroink'}.localが他端末と競合しています。設定からmDNSホスト名を変更できます`}
              </Alert>
            )}

            {ipUrl && ipUrl !== mobileUrl && (
              <Typography variant="labelMedium" sx={{ color: m3Colors.onSurfaceVariant, fontFamily: 'monospace', pt: 0.5 }}>
                {ipUrl}
              </Typography>
            )}
          </Stack>
        </Stack>
      </DialogContent>

      <DialogActions sx={{ px: 2, pb: 1 }}>
        <Button variant="contained" onClick={onClose} fullWidth>
          閉じる
        </Button>
      </DialogActions>
    </Dialog>
  );
});
QrDialog.displayName = 'QrDialog';
