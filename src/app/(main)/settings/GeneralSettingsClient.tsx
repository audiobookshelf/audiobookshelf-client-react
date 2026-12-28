'use client'

import Btn from '@/components/ui/Btn'
import Dropdown from '@/components/ui/Dropdown'
import { MultiSelect, MultiSelectItem } from '@/components/ui/MultiSelect'
import LanguageDropdown from '@/components/widgets/LanguageDropdown'
import { useBookCoverProviders, useMetadata } from '@/contexts/MetadataContext'
import { useGlobalToast } from '@/contexts/ToastContext'
import { useUser } from '@/contexts/UserContext'
import { useTypeSafeTranslations } from '@/hooks/useTypeSafeTranslations'
import { withBasePath } from '@/lib/basePath'
import { formatJsDate } from '@/lib/datefns'
import { BookshelfView, ServerSettings } from '@/types/api'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useMemo, useState, useTransition } from 'react'
import { updateServerSettings, updateSortingPrefixes } from './actions'
import { dateFormatOptions, timeFormatOptions } from './settingsConstants'
import SettingsToggleSwitch from './SettingsToggleSwitch'

function normalizeCorsOrigin(text: string): string {
  return text.trim().toLowerCase()
}

function isValidCorsOrigin(origin: string): boolean {
  if (!origin) {
    return false
  }
  try {
    new URL(origin)
    return true
  } catch {
    return false
  }
}

export default function GeneralSettingsClient() {
  const t = useTypeSafeTranslations()
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const { showToast } = useGlobalToast()
  const { serverSettings, mergeServerSettings } = useUser()
  const { ensureProvidersLoaded } = useMetadata()
  const bookCoverProviders = useBookCoverProviders()

  const [sortingPrefixes, setSortingPrefixes] = useState<string[]>(serverSettings.sortingPrefixes || [])

  const timeFormats = useMemo(
    () =>
      timeFormatOptions.map((option) => ({
        text: t(option.labelKey),
        value: option.value
      })),
    [t]
  )

  const corsAllowedItems = useMemo(() => {
    return (
      (serverSettings?.allowedOrigins || []).map?.((origin) => ({
        content: origin,
        value: origin
      })) || []
    )
  }, [serverSettings?.allowedOrigins])

  const sortingPrefixItems = useMemo(() => {
    return sortingPrefixes.map((prefix) => ({
      content: prefix,
      value: prefix
    }))
  }, [sortingPrefixes])

  const hasPrefixesChanged = useMemo(() => {
    const serverPrefixes = serverSettings?.sortingPrefixes || []
    return sortingPrefixes.some((p) => !serverPrefixes.includes(p)) || serverPrefixes.some((p) => !sortingPrefixes.includes(p))
  }, [sortingPrefixes, serverSettings?.sortingPrefixes])

  useEffect(() => {
    if (hasPrefixesChanged) return
    setSortingPrefixes(serverSettings.sortingPrefixes || [])
  }, [serverSettings.sortingPrefixes, hasPrefixesChanged])

  useEffect(() => {
    if (serverSettings?.scannerFindCovers) void ensureProvidersLoaded()
  }, [serverSettings?.scannerFindCovers, ensureProvidersLoaded])

  const exampleDateFormat = useMemo(() => {
    if (!serverSettings?.dateFormat) {
      return ''
    }
    return formatJsDate(new Date(2025, 9, 25), serverSettings.dateFormat)
  }, [serverSettings?.dateFormat])

  const exampleTimeFormat = useMemo(() => {
    if (!serverSettings?.timeFormat) {
      return ''
    }
    return formatJsDate(new Date(2025, 9, 25, 17, 30, 0), serverSettings.timeFormat)
  }, [serverSettings?.timeFormat])

  const handleSaveSettings = (updatedSettings: ServerSettings) => {
    const previousSettings = serverSettings

    // Optimistic update: toggles and app chrome (e.g. Chromecast) react before PATCH completes
    mergeServerSettings(updatedSettings)

    startTransition(async () => {
      try {
        const response = await updateServerSettings(updatedSettings)
        mergeServerSettings(response?.serverSettings)
      } catch (error) {
        // Revert optimistic update
        mergeServerSettings(previousSettings)
        console.error('Failed to update server settings:', error)
      }
    })
  }

  const handleSettingChanged = (key: keyof ServerSettings, value: boolean | string | string[]) => {
    if (isPending) {
      return
    }
    let newValue: boolean | BookshelfView | string | string[] = value
    if (key === 'homeBookshelfView' || key === 'bookshelfView') {
      newValue = value ? BookshelfView.STANDARD : BookshelfView.DETAIL
    }
    const updatedSettings = { ...serverSettings, [key]: newValue } as ServerSettings
    handleSaveSettings(updatedSettings)
  }

  const handleLanguageChanged = async (language: string) => {
    const previousSettings = serverSettings
    const updatedSettings = { ...serverSettings, language } as ServerSettings

    try {
      // Optimistic update until PATCH and cookie/refresh complete
      mergeServerSettings(updatedSettings)

      const response = await updateServerSettings(updatedSettings)
      mergeServerSettings(response?.serverSettings)

      // Set the language cookie
      await fetch(withBasePath('/internal-api/set-language'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ language })
      })

      // Refresh so next-intl picks up the language change
      router.refresh()
    } catch (error) {
      console.error('Failed to update language:', error)
      // Revert optimistic update
      mergeServerSettings(previousSettings)
      showToast(t('ToastFailedToUpdate'), { type: 'error' })
    }
  }

  const handleSortingPrefixesChanged = (items: MultiSelectItem<string>[]) => {
    const prefixes = [...new Set(items.map((item) => item.content.trim().toLowerCase()).filter((p) => p))]
    setSortingPrefixes(prefixes)
  }

  const handleCorsOriginValidationError = useCallback(
    (error: string) => {
      showToast(error, { type: 'error' })
    },
    [showToast]
  )

  const validateCorsOrigin = useCallback(
    (content: string): string | null => {
      const normalized = normalizeCorsOrigin(content)
      return isValidCorsOrigin(normalized) ? null : t('ToastInvalidUrls')
    },
    [t]
  )

  const mutateCorsOrigin = useCallback((_prev: string | null, text: string): string => {
    return normalizeCorsOrigin(text)
  }, [])

  const handleSaveSortingPrefixes = () => {
    const prefixes = [...new Set(sortingPrefixes.map((prefix) => prefix.trim().toLowerCase()).filter((p) => p))]
    if (!prefixes.length) {
      showToast(t('ToastSortingPrefixesEmptyError'), { type: 'error' })
      return
    }

    startTransition(async () => {
      try {
        const response = await updateSortingPrefixes(prefixes)
        mergeServerSettings(response?.serverSettings)
        if (response.rowsUpdated) {
          const rowsUpdated = response.rowsUpdated.toString()
          showToast(t('ToastSortingPrefixesUpdateSuccess', { 0: rowsUpdated }), { type: 'success' })
          if (response.serverSettings) {
            setSortingPrefixes(response.serverSettings.sortingPrefixes || [])
          }
        }
      } catch (error) {
        console.error('Failed to update prefixes', error)
        showToast(t('ToastFailedToUpdate'), { type: 'error' })
      }
    })
  }

  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
      <div className="flex flex-col gap-4 py-4">
        <div className="flex flex-col gap-2">
          <h2 className="text-base font-semibold">{t('HeaderSettingsStorage')}</h2>
          <SettingsToggleSwitch
            label={t('LabelSettingsStoreCoversWithItem')}
            value={serverSettings?.storeCoverWithItem}
            onChange={(value) => handleSettingChanged('storeCoverWithItem', value)}
            tooltip={t('LabelSettingsStoreCoversWithItemHelp')}
          />
          <SettingsToggleSwitch
            label={t('LabelSettingsStoreMetadataWithItem')}
            value={serverSettings?.storeMetadataWithItem}
            onChange={(value) => handleSettingChanged('storeMetadataWithItem', value)}
            tooltip={t('LabelSettingsStoreMetadataWithItemHelp')}
          />
        </div>
        <div className="flex flex-col gap-2">
          <h2 className="text-base font-semibold">{t('HeaderSettingsScanner')}</h2>
          <SettingsToggleSwitch
            label={t('LabelSettingsParseSubtitles')}
            value={serverSettings?.scannerParseSubtitle}
            onChange={(value) => handleSettingChanged('scannerParseSubtitle', value)}
            tooltip={t.rich('LabelSettingsParseSubtitlesHelp', {
              br: () => <br />
            })}
          />
          <SettingsToggleSwitch
            label={t('LabelSettingsFindCovers')}
            value={serverSettings?.scannerFindCovers}
            onChange={(value) => handleSettingChanged('scannerFindCovers', value)}
            tooltip={t.rich('LabelSettingsFindCoversHelp', {
              br: () => <br />
            })}
          />
          {serverSettings?.scannerFindCovers && (
            <div className="w-52 ps-10">
              <Dropdown
                size="small"
                items={bookCoverProviders}
                label={t('LabelCoverProvider')}
                value={serverSettings.scannerCoverProvider || 'google'}
                disabled={isPending}
                onChange={(value) => handleSettingChanged('scannerCoverProvider', String(value))}
              />
            </div>
          )}
          <SettingsToggleSwitch
            label={t('LabelSettingsPreferMatchedMetadata')}
            value={serverSettings?.scannerPreferMatchedMetadata}
            onChange={(value) => handleSettingChanged('scannerPreferMatchedMetadata', value)}
            tooltip={t('LabelSettingsPreferMatchedMetadataHelp')}
          />
          <SettingsToggleSwitch
            label={t('LabelSettingsEnableWatcher')}
            value={!serverSettings?.scannerDisableWatcher}
            onChange={(value) => handleSettingChanged('scannerDisableWatcher', !value)}
            tooltip={t('LabelSettingsEnableWatcherHelp')}
          />
        </div>
        <div className="flex flex-col gap-2">
          <h2 className="text-base font-semibold">{t('HeaderSettingsWebClient')}</h2>

          <SettingsToggleSwitch
            label={t('LabelSettingsChromecastSupport')}
            value={serverSettings?.chromecastEnabled}
            onChange={(value) => handleSettingChanged('chromecastEnabled', value)}
            tooltip={t('LabelSettingsChromecastSupportHelp')}
          />

          <SettingsToggleSwitch
            label={t('LabelSettingsAllowIframe')}
            value={serverSettings?.allowIframe}
            onChange={(value) => handleSettingChanged('allowIframe', value)}
            tooltip={t('LabelSettingsAllowIframeHelp')}
          />
        </div>
      </div>
      <div className="flex flex-col gap-4 py-4">
        <div className="flex flex-col gap-2">
          <h2 className="text-base font-semibold">{t('HeaderSettingsDisplay')}</h2>
          <SettingsToggleSwitch
            label={t('LabelSettingsHomePageBookshelfView')}
            value={serverSettings?.homeBookshelfView === BookshelfView.STANDARD}
            onChange={(value) => handleSettingChanged('homeBookshelfView', value)}
            tooltip={t('LabelSettingsBookshelfViewHelp')}
          />
          <SettingsToggleSwitch
            label={t('LabelSettingsLibraryBookshelfView')}
            value={serverSettings?.bookshelfView === BookshelfView.STANDARD}
            onChange={(value) => handleSettingChanged('bookshelfView', value)}
            tooltip={t('LabelSettingsBookshelfViewHelp')}
          />
          <SettingsToggleSwitch
            label={t('LabelSettingsCollapseSeriesByDefault')}
            value={serverSettings?.collapseSeriesByDefault}
            onChange={(value) => handleSettingChanged('collapseSeriesByDefault', value)}
            tooltip={t('LabelSettingsCollapseSeriesByDefaultHelp')}
          />
          <SettingsToggleSwitch
            label={t('LabelSettingsShowSubtitlesByDefault')}
            value={serverSettings?.showSubtitlesByDefault}
            onChange={(value) => handleSettingChanged('showSubtitlesByDefault', value)}
            tooltip={t('LabelSettingsShowSubtitlesByDefaultHelp')}
          />
          <SettingsToggleSwitch
            label={t('LabelSettingsSortingIgnorePrefixes')}
            value={serverSettings?.sortingIgnorePrefix}
            onChange={(value) => handleSettingChanged('sortingIgnorePrefix', value)}
            tooltip={t('LabelSettingsSortingIgnorePrefixesHelp')}
          />
          {serverSettings?.sortingIgnorePrefix && (
            <div className="mb-2 w-full max-w-82 ps-10">
              <MultiSelect
                label={t('LabelPrefixesToIgnore')}
                items={sortingPrefixItems}
                showEdit
                onItemEdited={(value: MultiSelectItem<string>) => {
                  const updatedPrefixes = sortingPrefixes.map((item) => (item === value.value ? value.content : item))
                  handleSortingPrefixesChanged(updatedPrefixes.map((p) => ({ content: p, value: p })))
                }}
                onItemRemoved={(value: MultiSelectItem<string>) => {
                  const updatedPrefixes = sortingPrefixes.filter((item) => item !== value.content)
                  handleSortingPrefixesChanged(updatedPrefixes.map((p) => ({ content: p, value: p })))
                }}
                onItemAdded={(value: MultiSelectItem<string>) => {
                  if (!sortingPrefixes.includes(value.content)) {
                    handleSortingPrefixesChanged([...sortingPrefixes, value.content].map((p) => ({ content: p, value: p })))
                  }
                }}
                selectedItems={sortingPrefixItems}
              />
              {hasPrefixesChanged && (
                <div className="flex justify-end py-1">
                  <Btn onClick={handleSaveSortingPrefixes} disabled={isPending} loading={isPending} color="bg-success text-success-foreground" size="small">
                    {t('ButtonSave')}
                  </Btn>
                </div>
              )}
            </div>
          )}
          <div className="w-full max-w-72">
            <Dropdown
              items={dateFormatOptions}
              label={t('LabelSettingsDateFormat')}
              value={serverSettings?.dateFormat}
              onChange={(value) => handleSettingChanged('dateFormat', value as string)}
            />
            <p className="text-foreground-muted mb-2 px-1 text-xs">{t('LabelExampleWithValue', { 0: exampleDateFormat })}</p>
          </div>
          <div className="w-full max-w-72">
            <Dropdown
              items={timeFormats}
              label={t('LabelSettingsTimeFormat')}
              value={serverSettings?.timeFormat}
              onChange={(value) => handleSettingChanged('timeFormat', value as string)}
            />
            <p className="text-foreground-muted mb-2 px-1 text-xs">{t('LabelExampleWithValue', { 0: exampleTimeFormat })}</p>
          </div>
          <div className="w-full max-w-72">
            <LanguageDropdown value={serverSettings?.language} onChange={handleLanguageChanged} />
          </div>
        </div>
        <div className="flex flex-col gap-2">
          <h2 className="text-base font-semibold">{t('HeaderSettingsSecurity')}</h2>
          <div className="w-full max-w-72">
            <MultiSelect
              label={t('LabelCorsAllowed')}
              items={corsAllowedItems}
              showEdit
              onMutate={mutateCorsOrigin}
              onValidate={validateCorsOrigin}
              onValidationError={handleCorsOriginValidationError}
              onItemEdited={(value: MultiSelectItem<string>) => {
                handleSettingChanged('allowedOrigins', serverSettings?.allowedOrigins?.map((item) => (item === value.value ? value.content : item)) as string[])
              }}
              onItemRemoved={(value: MultiSelectItem<string>) => {
                handleSettingChanged('allowedOrigins', serverSettings?.allowedOrigins?.filter((item) => item !== value.content) as string[])
              }}
              onItemAdded={(value: MultiSelectItem<string>) => {
                if (!corsAllowedItems.some((item) => item.content === value.content)) {
                  handleSettingChanged('allowedOrigins', [...serverSettings?.allowedOrigins, value.content] as string[])
                } else {
                  handleSettingChanged('allowedOrigins', serverSettings?.allowedOrigins?.filter((item) => item !== value.content) as string[])
                }
              }}
              selectedItems={corsAllowedItems}
            />
          </div>
        </div>
      </div>
    </div>
  )
}
