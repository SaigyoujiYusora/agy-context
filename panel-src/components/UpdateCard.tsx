import React, { type ReactElement } from 'react';
import { writeClipboard } from '../platform/primitives';
import { appState, notify, triggerUpdateCheck } from '../platform/agyStore';

const h = React.createElement;

export function UpdateCard({ updateStatus, locale }: { updateStatus: any; locale: 'zh' | 'en' }): ReactElement {
  const QV = (globalThis as any).__AGY_QUOTA_VIEW__;
  const isEn = locale === 'en';
  const curVer = updateStatus?.currentVersion || '--';
  const latestVer = updateStatus?.latestVersion || '';
  const hasUpdate = Boolean(updateStatus?.hasUpdate && latestVer);
  const errMsg = updateStatus?.error || '';
  const checkedAtMs = Number(updateStatus?.checkedAtMs || 0);
  const sourceLabel = updateStatus?.source === 'github_release'
    ? 'GitHub Release'
    : updateStatus?.source === 'github_main'
      ? 'GitHub main'
      : '';
  const linkUrl = updateStatus?.releaseUrl || updateStatus?.repoUrl || 'https://github.com/SaigyoujiYusora/agy-context';
  const updateCmd = 'git pull && pwsh ./install.ps1';

  let badgeClass = 'agy-update-badge is-ok';
  let badgeText = isEn ? 'Not checked yet' : '尚未检查';
  if (hasUpdate) {
    badgeClass = 'agy-update-badge is-new';
    badgeText = isEn ? `Update available: v${latestVer}` : `发现新版本 v${latestVer}`;
  } else if (errMsg) {
    badgeClass = 'agy-update-badge is-err';
    badgeText = isEn ? 'Check failed' : '检查失败';
  } else if (checkedAtMs > 0) {
    badgeClass = 'agy-update-badge is-ok';
    badgeText = isEn ? 'Up to date' : '已是最新版本';
  }

  const metaParts: string[] = [];
  if (checkedAtMs > 0 && QV?.fmtClockHms) {
    const clock = QV.fmtClockHms(checkedAtMs);
    metaParts.push(isEn ? `Last checked ${clock}` : `上次检查 ${clock}`);
  }
  if (sourceLabel) metaParts.push(sourceLabel);
  if (errMsg) metaParts.push(errMsg);
  if (metaParts.length === 0) {
    metaParts.push(isEn ? 'Auto-checks GitHub every 12h' : '每 12 小时自动检测一次 GitHub 更新');
  }

  const handleCopyCmd = () => {
    void writeClipboard(updateCmd);
    appState.updateCmdCopied = true;
    notify();
    setTimeout(() => {
      appState.updateCmdCopied = false;
      notify();
    }, 1800);
  };

  return h('section', { className: `agy-update-card${hasUpdate ? ' has-update' : ''}` },
    h('div', { className: 'agy-update-top' },
      h('div', { className: 'agy-update-info' },
        h('div', { className: 'agy-update-title-row' },
          h('span', { className: 'agy-update-title' }, isEn ? 'Update Check' : '检查更新'),
          h('span', { className: 'agy-update-ver' }, `v${curVer}`),
          h('span', { className: badgeClass, title: errMsg || undefined }, badgeText)
        ),
        h('div', { className: 'agy-update-meta' }, metaParts.join(' · '))
      ),
      h('div', { className: 'agy-update-actions' },
        h('button', {
          type: 'button',
          className: 'agy-update-btn',
          disabled: appState.updateChecking,
          onClick: triggerUpdateCheck
        }, appState.updateChecking ? (isEn ? 'Checking…' : '检查中…') : (isEn ? 'Check now' : '立即检查')),
        hasUpdate
          ? h('a', {
              className: 'agy-update-btn is-primary',
              href: linkUrl,
              target: '_blank',
              rel: 'noreferrer'
            }, isEn ? 'View release' : '查看新版本')
          : null
      )
    ),
    hasUpdate && updateStatus?.notes
      ? h('pre', { className: 'agy-update-notes' }, updateStatus.notes)
      : null,
    hasUpdate
      ? h('div', { className: 'agy-update-cmd-row' },
          h('code', null, updateCmd),
          h('button', { type: 'button', className: 'agy-update-btn', onClick: handleCopyCmd },
            appState.updateCmdCopied ? (isEn ? 'Copied ✓' : '已复制 ✓') : (isEn ? 'Copy' : '复制命令')
          )
        )
      : null
  );
}
