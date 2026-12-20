'use client'

import CollectionEditModal from '@/components/modals/CollectionEditModal'
import RssFeedOpenCloseModal from '@/components/modals/RssFeedOpenCloseModal'
import ConfirmDialog from '@/components/widgets/ConfirmDialog'
import CollectionGroupCover from '@/components/widgets/media-card/CollectionGroupCover'
import MediaCardFrame from '@/components/widgets/media-card/MediaCardFrame'
import MediaCardMoreMenu from '@/components/widgets/media-card/MediaCardMoreMenu'
import MediaCardOverlayContainer from '@/components/widgets/media-card/MediaCardOverlayContainer'
import MediaCardStandardFooter from '@/components/widgets/media-card/MediaCardStandardFooter'
import MediaOverlayIconBtn from '@/components/widgets/media-card/MediaOverlayIconBtn'
import { useCollectionCardActions } from '@/components/widgets/media-card/useCollectionCardActions'
import { useCardSize } from '@/contexts/CardSizeContext'
import { useBookCoverAspectRatio } from '@/contexts/LibraryContext'
import { useUser } from '@/contexts/UserContext'
import { usePrimaryInputCanHover } from '@/hooks/useMediaQuery'
import { useTypeSafeTranslations } from '@/hooks/useTypeSafeTranslations'
import { mergeClasses } from '@/lib/merge-classes'
import type { Collection } from '@/types/api'
import { BookshelfView } from '@/types/api'
import { useRouter } from 'next/navigation'
import { memo, useCallback, useEffect, useId, useMemo, useState, type KeyboardEvent } from 'react'
import LoadingSpinner from '../LoadingSpinner'

interface CollectionCardProps {
  /** The collection to display */
  collection: Collection
  /** View mode (standard or detail) */
  bookshelfView: BookshelfView
  sizeMultiplier?: number
  /** Whether the card is in selection mode */
  isSelectionMode?: boolean
  /** Whether the card is currently selected */
  selected?: boolean
  /** Callback when the select button is clicked */
  onSelect?: (event: React.MouseEvent) => void
  /** Callback to open RSS feed modal */
  onOpenRssFeedModal?: (collection: Collection) => void
  /** Whether to show the selection button */
  showSelectedButton?: boolean
}

function CollectionCard(props: CollectionCardProps) {
  const {
    collection,
    bookshelfView,
    sizeMultiplier,
    isSelectionMode = false,
    selected = false,
    onSelect,
    onOpenRssFeedModal,
    showSelectedButton = false
  } = props

  const router = useRouter()
  const coverAspect = useBookCoverAspectRatio()
  const { userCanUpdate, userIsAdminOrUp } = useUser()
  const { sizeMultiplier: contextSizeMultiplier } = useCardSize()
  const cardId = useId()
  const t = useTypeSafeTranslations()

  const primaryInputCanHover = usePrimaryInputCanHover()
  const [isHovering, setIsHovering] = useState(false)
  const [isMoreMenuOpen, setIsMoreMenuOpen] = useState(false)
  const [editModalOpen, setEditModalOpen] = useState(false)
  const [rssFeedModalOpen, setRssFeedModalOpen] = useState(false)
  const [rssFeed, setRssFeed] = useState(collection.rssFeed ?? null)

  useEffect(() => {
    setRssFeed(collection.rssFeed ?? null)
  }, [collection.rssFeed])

  // Use prop to override context value if provided
  const effectiveSizeMultiplier = sizeMultiplier ?? contextSizeMultiplier

  const books = useMemo(() => collection.books || [], [collection.books])

  // Cover dimensions - collection card is wider (2x width of a single book cover)
  const coverHeight = useMemo(() => 192 * effectiveSizeMultiplier, [effectiveSizeMultiplier])
  // Collection card is wider (2x width of a single book cover)
  const coverWidth = useMemo(() => (coverHeight / coverAspect) * 2, [coverHeight, coverAspect])

  // Label font size based on width
  const labelFontSize = useMemo(() => (coverWidth < 160 ? 0.75 : 0.9), [coverWidth])

  // Display title
  const displayTitle = useMemo(() => collection.name || '\u00A0', [collection.name])

  const isAlternativeBookshelfView = bookshelfView === BookshelfView.DETAIL

  const showHover = primaryInputCanHover && isHovering
  const showOverlay = (showHover || isSelectionMode || isMoreMenuOpen) && !false // not processing locally

  const handleCardClick = useCallback(() => {
    router.push(`/library/${collection.libraryId}/collection/${collection.id}`)
  }, [collection.id, collection.libraryId, router])

  const handleEditClick = useCallback((event: React.MouseEvent) => {
    event.preventDefault()
    event.stopPropagation()
    setEditModalOpen(true)
  }, [])

  const handleCloseEditModal = useCallback(() => {
    setEditModalOpen(false)
  }, [])

  // Selection handler - kept for future use
  const handleSelectClick = useCallback(
    (event: React.MouseEvent) => {
      event.preventDefault()
      event.stopPropagation()
      onSelect?.(event)
    },
    [onSelect]
  )

  const handleOpenRssFeedModal = useCallback(() => {
    if (onOpenRssFeedModal) {
      onOpenRssFeedModal(collection)
    } else {
      setRssFeedModalOpen(true)
    }
  }, [collection, onOpenRssFeedModal])

  const handleCloseRssFeedModal = useCallback(() => {
    setRssFeedModalOpen(false)
  }, [])

  const handleMoreMenuOpenChange = useCallback((isOpen: boolean) => {
    setIsMoreMenuOpen(isOpen)
    if (!isOpen) {
      setIsHovering(false)
    }
  }, [])

  const { processing, confirmState, closeConfirm, handleMoreAction, moreMenuItems } = useCollectionCardActions({
    collection,
    rssFeed,
    onOpenRssFeedModal: handleOpenRssFeedModal
  })

  const handleCardKeyDown = useCallback(
    (event: KeyboardEvent) => {
      if (event.defaultPrevented || processing) return
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault()
        event.stopPropagation()
        handleCardClick()
      }
    },
    [handleCardClick, processing]
  )

  return (
    <>
      <MediaCardFrame
        width={coverWidth}
        height={coverHeight}
        onClick={!processing ? handleCardClick : undefined}
        onKeyDown={handleCardKeyDown}
        onMouseEnter={() => setIsHovering(true)}
        onMouseLeave={() => setIsHovering(false)}
        cardId={cardId}
        cy-id="collectionCard"
        cover={<CollectionGroupCover books={books} width={coverWidth} height={coverHeight} />}
        overlay={
          <>
            {/* Hover overlay */}
            {showOverlay && (
              <MediaCardOverlayContainer isSelectionMode={isSelectionMode} selected={selected}>
                {/* Selection button */}
                {showSelectedButton && (isSelectionMode || showHover) && (
                  <MediaOverlayIconBtn
                    cyId="selectButton"
                    position="top-start"
                    icon={selected ? 'radio_button_checked' : 'radio_button_unchecked'}
                    onClick={handleSelectClick}
                    ariaLabel={selected ? t('ButtonDeselect') : t('ButtonSelect')}
                    selected={selected}
                    tabIndex={-1}
                  />
                )}

                {/* Edit button */}
                {userCanUpdate && !isSelectionMode && (
                  <MediaOverlayIconBtn cyId="editButton" position="top-end" icon="edit" onClick={handleEditClick} ariaLabel={t('ButtonEdit')} />
                )}

                {/* More menu button */}
                {!isSelectionMode && moreMenuItems.length > 0 && (
                  <div
                    cy-id="moreButton"
                    className="absolute inset-e-0 bottom-0 cursor-pointer hover:scale-125 md:block hover:[&_.material-symbols]:text-yellow-300!"
                  >
                    <MediaCardMoreMenu
                      items={moreMenuItems}
                      cardId={cardId}
                      processing={processing}
                      onAction={handleMoreAction}
                      onOpenChange={handleMoreMenuOpenChange}
                    />
                  </div>
                )}
              </MediaCardOverlayContainer>
            )}

            {/* Processing overlay */}
            {processing && (
              <div cy-id="loadingSpinner" className="absolute inset-s-0 top-0 z-10 flex h-full w-full items-center justify-center rounded-sm bg-black/40">
                <LoadingSpinner size="la-lg" />
              </div>
            )}

            {/* RSS feed indicator */}
            {rssFeed && !isSelectionMode && !showHover && (
              <div
                cy-id="rssFeed"
                className={mergeClasses('absolute inset-s-[0.375em] top-[0.375em] z-10', 'flex items-center justify-center rounded-full bg-black/40 shadow-sm')}
                style={{ width: '1.5em', height: '1.5em' }}
              >
                <span className="material-symbols text-orange-500" aria-hidden="true" style={{ fontSize: '1em' }}>
                  rss_feed
                </span>
              </div>
            )}
          </>
        }
        footer={
          isAlternativeBookshelfView ? (
            // Detail view footer
            <div cy-id="detailBottomText" className="relative inset-s-0 inset-e-0 z-30 mx-auto rounded-md py-[0.25em] text-center">
              <p cy-id="detailBottomDisplayTitle" className="truncate" style={{ fontSize: `${labelFontSize}em` }}>
                {displayTitle}
              </p>
            </div>
          ) : (
            // Standard view footer (shiny black placard)
            <MediaCardStandardFooter displayTitle={displayTitle} fontSize={labelFontSize} width={Math.min(200, coverWidth)} />
          )
        }
      />

      {editModalOpen && <CollectionEditModal isOpen collection={collection} onClose={handleCloseEditModal} />}

      {rssFeedModalOpen && userIsAdminOrUp && (
        <RssFeedOpenCloseModal
          isOpen
          onClose={handleCloseRssFeedModal}
          onFeedChange={setRssFeed}
          entity={{ id: collection.id, name: collection.name, type: 'collection', feed: rssFeed }}
        />
      )}

      {/* Confirm dialog for delete */}
      {confirmState && (
        <ConfirmDialog
          isOpen={confirmState.isOpen}
          message={confirmState.message}
          checkboxLabel={confirmState.checkboxLabel}
          yesButtonText={confirmState.yesButtonText}
          yesButtonClassName={confirmState.yesButtonClassName}
          onClose={closeConfirm}
          onConfirm={(value) => {
            confirmState.onConfirm(value)
          }}
        />
      )}
    </>
  )
}

/**
 * Memoized CollectionCard component to prevent unnecessary re-renders.
 */
const MemoizedCollectionCard = memo(CollectionCard)

export default MemoizedCollectionCard
