import LoadingIndicator from '@/components/ui/LoadingIndicator'
import ProgressIndicator from '@/components/ui/ProgressIndicator'
import { useTypeSafeTranslations } from '@/hooks/useTypeSafeTranslations'
import type { LibraryItemUploadProgress } from '@/lib/libraryItemUpload'
import { bytesPretty } from '@/lib/string'

export default function UploadProgress({ progress }: { progress: LibraryItemUploadProgress }) {
  const t = useTypeSafeTranslations()
  const { extracting, percent, loaded, total } = progress
  const label = extracting ? 'MessageExtracting' : 'MessageUploading'

  return (
    <LoadingIndicator label={t(label)}>
      {total > 0 && (
        <>
          <ProgressIndicator key={label} progress={percent} />
          <p className="text-foreground-muted mt-2 text-center text-xs">
            <span className="whitespace-nowrap">{bytesPretty(loaded)}</span> / <span className="whitespace-nowrap">{bytesPretty(total)}</span>
          </p>
        </>
      )}
    </LoadingIndicator>
  )
}
