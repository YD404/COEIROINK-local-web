import React from 'react';
import { Avatar, Box, ButtonBase, Chip, Skeleton, Stack, Tooltip } from '@mui/material';
import { IconAction } from './IconAction';
import CloudDoneIcon from '@mui/icons-material/CloudDone';
import CloudOffIcon from '@mui/icons-material/CloudOff';
import type { SpeakerItem } from '../lib/types';
import { iconUrl } from '../lib/api';
import { m3Colors, shapeScale } from '../theme/materialTheme';

interface Props {
  speakers: SpeakerItem[];
  offline: boolean;
  loading: boolean;
  speakerUuid: string;
  styleId: number;
  onSelect: (speakerUuid: string, styleId: number) => void;
  onRefresh: () => void;
}

export const StyleAvatar: React.FC<{
  speaker?: SpeakerItem;
  styleId: number;
  offline: boolean;
  size?: number;
}> = React.memo(({ speaker, styleId, offline, size = 40 }) => (
  <Avatar
    src={speaker && !offline ? iconUrl(speaker.speakerUuid, styleId) : undefined}
    alt={speaker?.speakerName ?? ''}
    sx={{ width: size, height: size }}
  >
    {speaker?.speakerName.slice(0, 1) ?? '?'}
  </Avatar>
));
StyleAvatar.displayName = 'StyleAvatar';

export const CharacterPicker: React.FC<Props> = React.memo(
  ({ speakers, offline, loading, speakerUuid, styleId, onSelect, onRefresh }) => {
    const current = speakers.find((s) => s.speakerUuid === speakerUuid);

    return (
      <Box>
        <Stack
          direction="row"
          spacing={1}
          role="listbox"
          aria-label="キャラクター"
          sx={{ overflowX: 'auto', pb: 1, px: 2, scrollSnapType: 'x proximity' }}
        >
          {loading &&
            Array.from({ length: 5 }).map((_, i) => (
              <Skeleton key={i} variant="circular" width={56} height={56} sx={{ flexShrink: 0 }} />
            ))}
          {!loading &&
            speakers.map((spk) => {
              const selected = spk.speakerUuid === speakerUuid;
              const shownStyle = selected ? styleId : spk.styles[0]?.styleId ?? 0;
              return (
                <Tooltip key={spk.speakerUuid} title={spk.speakerName}>
                  <ButtonBase
                    role="option"
                    aria-selected={selected}
                    aria-label={spk.speakerName}
                    onClick={() => onSelect(spk.speakerUuid, spk.styles[0]?.styleId ?? 0)}
                    sx={{
                      flexShrink: 0,
                      p: 0.5,
                      borderRadius: `${shapeScale.large}px`,
                      scrollSnapAlign: 'start',
                      color: m3Colors.onSurface,
                      backgroundColor: selected ? m3Colors.secondaryContainer : 'transparent',
                    }}
                  >
                    <StyleAvatar speaker={spk} styleId={shownStyle} offline={offline} size={52} />
                  </ButtonBase>
                </Tooltip>
              );
            })}
          <Box sx={{ alignSelf: 'center' }}>
            {/* #ff4284 は文字には足りないが、アイコンなら 3:1 を満たす */}
            <IconAction
              icon={offline ? <CloudOffIcon sx={{ color: m3Colors.error }} /> : <CloudDoneIcon />}
              label={offline ? '未接続' : '接続中'}
              ariaLabel={offline ? '未接続 再接続' : '接続中 再接続'}
              onClick={onRefresh}
            />
          </Box>
        </Stack>

        {current && current.styles.length > 1 && (
          <Stack direction="row" spacing={1} sx={{ overflowX: 'auto', px: 2, pb: 1 }} aria-label="スタイル">
            {current.styles.map((st) => {
              const selected = st.styleId === styleId;
              return (
                <Chip
                  key={st.styleId}
                  label={st.styleName}
                  variant={selected ? 'filled' : 'outlined'}
                  aria-pressed={selected}
                  avatar={<StyleAvatar speaker={current} styleId={st.styleId} offline={offline} size={24} />}
                  onClick={() => onSelect(current.speakerUuid, st.styleId)}
                  sx={{ flexShrink: 0 }}
                />
              );
            })}
          </Stack>
        )}
      </Box>
    );
  },
);
CharacterPicker.displayName = 'CharacterPicker';
