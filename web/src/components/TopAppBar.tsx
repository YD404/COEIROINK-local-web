import React, { useRef, useState } from 'react';
import { AppBar, LinearProgress, ListItemIcon, ListItemText, Menu, MenuItem, Toolbar, Typography } from '@mui/material';
import PlaylistPlayIcon from '@mui/icons-material/PlaylistPlay';
import StopIcon from '@mui/icons-material/Stop';
import FolderZipIcon from '@mui/icons-material/FolderZip';
import MergeTypeIcon from '@mui/icons-material/MergeType';
import SaveIcon from '@mui/icons-material/Save';
import DescriptionIcon from '@mui/icons-material/Description';
import FileOpenIcon from '@mui/icons-material/FileOpen';
import SettingsIcon from '@mui/icons-material/Settings';
import MenuBookIcon from '@mui/icons-material/MenuBook';
import QrCode2Icon from '@mui/icons-material/QrCode2';
import PowerSettingsNewIcon from '@mui/icons-material/PowerSettingsNew';
import MenuIcon from '@mui/icons-material/Menu';
import { IconAction } from './IconAction';
import { m3Colors } from '../theme/materialTheme';

interface Props {
  offline?: boolean;
  serverStopped?: boolean;
  playingAll: boolean;
  onPlayAll: () => void;
  onStop: () => void;
  onSaveProject: () => void;
  onDownloadZip: () => void;
  onDownloadJoined: () => void;
  onOpenProject: (file: File) => void;
  onOpenDictionary: () => void;
  onOpenSettings: () => void;
  onOpenQr?: () => void;
  onShutdown?: () => void;
  // 0〜1 の進捗。null で非表示
  progress: number | null;
}

export const TopAppBar: React.FC<Props> = React.memo(
  ({
    offline,
    serverStopped,
    playingAll,
    onPlayAll,
    onStop,
    onSaveProject,
    onDownloadZip,
    onDownloadJoined,
    onOpenProject,
    onOpenDictionary,
    onOpenSettings,
    onOpenQr,
    onShutdown,
    progress,
  }) => {
    const fileRef = useRef<HTMLInputElement>(null);
    const [saveAnchor, setSaveAnchor] = useState<HTMLElement | null>(null);
    const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
    const busy = progress !== null;
    const synthDisabled = Boolean(offline || serverStopped);
    const exportDisabled = synthDisabled || busy;

    return (
      <AppBar position="sticky">
        {/* 操作名を出すぶん、375px 幅で1行に収まるようタイトルは titleMedium にする */}
        <Toolbar disableGutters sx={{ gap: 0.5, pl: 2, pr: 0.5 }}>
          <Typography
            variant="titleMedium"
            component="h1"
            sx={{ flex: 1, minWidth: 0, color: m3Colors.onSurface, overflowWrap: 'anywhere' }}
          >
            COEIROINK ローカルWeb
          </Typography>

          <IconAction
            icon={playingAll ? <StopIcon /> : <PlaylistPlayIcon />}
            label={playingAll ? '停止' : '連続再生'}
            showLabel
            onClick={playingAll ? onStop : onPlayAll}
            disabled={synthDisabled || (busy && !playingAll)}
          />
          <IconAction
            icon={<SaveIcon />}
            label="保存"
            ariaLabel="保存メニュー"
            showLabel
            disabled={Boolean(serverStopped) || busy}
            onClick={(e) => setSaveAnchor(e.currentTarget)}
          />
          <Menu anchorEl={saveAnchor} open={Boolean(saveAnchor)} onClose={() => setSaveAnchor(null)}>
            <MenuItem
              onClick={() => {
                setSaveAnchor(null);
                onSaveProject();
              }}
            >
              <ListItemIcon>
                <DescriptionIcon />
              </ListItemIcon>
              <ListItemText>プロジェクト (.cink)</ListItemText>
            </MenuItem>
            <MenuItem
              disabled={exportDisabled}
              onClick={() => {
                setSaveAnchor(null);
                onDownloadZip();
              }}
            >
              <ListItemIcon>
                <FolderZipIcon />
              </ListItemIcon>
              <ListItemText>音声 (ZIP)</ListItemText>
            </MenuItem>
            <MenuItem
              disabled={exportDisabled}
              onClick={() => {
                setSaveAnchor(null);
                onDownloadJoined();
              }}
            >
              <ListItemIcon>
                <MergeTypeIcon />
              </ListItemIcon>
              <ListItemText>連結音声 (WAV)</ListItemText>
            </MenuItem>
          </Menu>
          <IconAction
            icon={<FileOpenIcon />}
            label="読込"
            ariaLabel="プロジェクト読込"
            showLabel
            disabled={Boolean(serverStopped) || busy}
            onClick={() => fileRef.current?.click()}
          />
          <IconAction
            icon={<MenuIcon />}
            label="メニュー"
            ariaLabel="メニュー"
            showLabel
            disabled={Boolean(serverStopped)}
            onClick={(e) => setMenuAnchor(e.currentTarget)}
          />
          <Menu anchorEl={menuAnchor} open={Boolean(menuAnchor)} onClose={() => setMenuAnchor(null)}>
            <MenuItem
              onClick={() => {
                setMenuAnchor(null);
                onOpenDictionary();
              }}
            >
              <ListItemIcon>
                <MenuBookIcon />
              </ListItemIcon>
              <ListItemText>辞書</ListItemText>
            </MenuItem>
            <MenuItem
              onClick={() => {
                setMenuAnchor(null);
                onOpenSettings();
              }}
            >
              <ListItemIcon>
                <SettingsIcon />
              </ListItemIcon>
              <ListItemText>設定</ListItemText>
            </MenuItem>
            {onOpenQr && (
              <MenuItem
                onClick={() => {
                  setMenuAnchor(null);
                  onOpenQr();
                }}
              >
                <ListItemIcon>
                  <QrCode2Icon />
                </ListItemIcon>
                <ListItemText>QRコード</ListItemText>
              </MenuItem>
            )}
            {onShutdown && (
              <MenuItem
                onClick={() => {
                  setMenuAnchor(null);
                  onShutdown();
                }}
              >
                <ListItemIcon>
                  <PowerSettingsNewIcon />
                </ListItemIcon>
                <ListItemText>終了</ListItemText>
              </MenuItem>
            )}
          </Menu>
          {/* iOS では未知の拡張子や application/json を accept に指定すると .cink が選択できないため未指定にする */}
          <input
            ref={fileRef}
            type="file"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onOpenProject(f);
              e.target.value = '';
            }}
          />
        </Toolbar>
        {busy && <LinearProgress variant="determinate" value={Math.round((progress ?? 0) * 100)} aria-label="進捗" />}
      </AppBar>
    );
  },
);
TopAppBar.displayName = 'TopAppBar';
