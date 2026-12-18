import { jsPDF } from 'jspdf'

const DEFAULT_BUCKET = 'player-evidence'

function slugifyTitle(title) {
  const cleaned = String(title || 'all-tournaments')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return cleaned || 'all-tournaments'
}

function getStatusPriority(reg) {
  const status = String(reg?.status || '').toLowerCase()
  if (status === 'approved' || status === 'confirmed') return 0
  if (status === 'pending') return 1
  return 2
}

function loadImageAsDataUrl(url, timeoutMs = 10000) {
  return new Promise((resolve) => {
    if (!url || typeof window === 'undefined') {
      resolve(null)
      return
    }

    let settled = false
    const img = new Image()
    img.crossOrigin = 'anonymous'

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true
        resolve(null)
      }
    }, timeoutMs)

    img.onload = () => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      try {
        const w = img.naturalWidth || img.width
        const h = img.naturalHeight || img.height
        if (!w || !h) {
          resolve(null)
          return
        }
        const maxDim = 1200
        const scale = Math.min(1, maxDim / Math.max(w, h))
        const canvas = document.createElement('canvas')
        canvas.width = Math.max(1, Math.round(w * scale))
        canvas.height = Math.max(1, Math.round(h * scale))
        const ctx = canvas.getContext('2d')
        if (!ctx) {
          resolve(null)
          return
        }
        ctx.fillStyle = '#090909'
        ctx.fillRect(0, 0, canvas.width, canvas.height)
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
        const dataUrl = canvas.toDataURL('image/jpeg', 0.85)
        resolve({ dataUrl, width: canvas.width, height: canvas.height })
      } catch {
        resolve(null)
      }
    }

    img.onerror = () => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(null)
    }

    img.src = url
  })
}

async function resolveEvidenceUrls({
  registrations,
  supabase,
  isSupabaseConfigured,
  bucketName = DEFAULT_BUCKET,
}) {
  const urlByRegKey = new Map()
  if (!isSupabaseConfigured || !supabase || registrations.length === 0) {
    return urlByRegKey
  }

  const userIds = Array.from(
    new Set(
      registrations
        .map((r) => r.userId)
        .filter((id) => id && typeof id === 'string' && !id.startsWith('guest-'))
    )
  )
  const gameUids = Array.from(
    new Set(
      registrations
        .map((r) => r.freeFireUid)
        .filter((uid) => uid && uid !== 'N/A')
    )
  )

  const byUserId = new Map()
  const byGameUid = new Map()

  try {
    if (userIds.length > 0) {
      const { data: userRows } = await supabase
        .from('player_identity_evidence')
        .select('user_id, game_uid, storage_path, created_at')
        .in('user_id', userIds)
        .order('created_at', { ascending: false })

      ;(userRows || []).forEach((row) => {
        if (row.user_id && row.storage_path && !byUserId.has(row.user_id)) {
          byUserId.set(row.user_id, row.storage_path)
        }
        if (row.game_uid && row.storage_path && !byGameUid.has(String(row.game_uid))) {
          byGameUid.set(String(row.game_uid), row.storage_path)
        }
      })
    }

    if (gameUids.length > 0) {
      const { data: uidRows } = await supabase
        .from('player_identity_evidence')
        .select('user_id, game_uid, storage_path, created_at')
        .in('game_uid', gameUids)
        .order('created_at', { ascending: false })

      ;(uidRows || []).forEach((row) => {
        if (row.game_uid && row.storage_path && !byGameUid.has(String(row.game_uid))) {
          byGameUid.set(String(row.game_uid), row.storage_path)
        }
      })
    }
  } catch (err) {
    console.warn('[exportRegistrationsPdf] Failed querying player_identity_evidence:', err)
  }

  const pathsToSign = new Set()
  const regToPath = new Map()

  registrations.forEach((reg, idx) => {
    const key = reg.id || reg.referenceId || `reg-${idx}`
    const path =
      (reg.userId && byUserId.get(reg.userId)) ||
      (reg.freeFireUid && byGameUid.get(String(reg.freeFireUid))) ||
      reg.storagePath ||
      reg.storage_path ||
      null
    if (path) {
      regToPath.set(key, path)
      pathsToSign.add(path)
    }
  })

  const signedByPath = new Map()
  if (pathsToSign.size > 0) {
    try {
      const pathArray = Array.from(pathsToSign)
      const { data: signedList, error: signErr } = await supabase.storage
        .from(bucketName)
        .createSignedUrls(pathArray, 3600)

      if (!signErr && Array.isArray(signedList)) {
        signedList.forEach((item) => {
          if (item?.path && item?.signedUrl) {
            signedByPath.set(item.path, item.signedUrl)
          }
        })
      }
    } catch (err) {
      console.warn('[exportRegistrationsPdf] Failed batch signing URLs:', err)
    }
  }

  registrations.forEach((reg, idx) => {
    const key = reg.id || reg.referenceId || `reg-${idx}`
    const path = regToPath.get(key)
    const fallbackDirect = reg.screenshotUrl || reg.avatarUrl || reg.avatar_url || null
    const resolvedUrl = (path && signedByPath.get(path)) || fallbackDirect || null
    if (resolvedUrl) {
      urlByRegKey.set(key, resolvedUrl)
    }
  })

  return urlByRegKey
}

function drawStatusBadge(doc, statusText, rightX, topY) {
  const normalized = String(statusText || 'Pending').toUpperCase()
  let bg = [39, 39, 42]
  let fg = [245, 197, 24]
  if (normalized === 'APPROVED' || normalized === 'CONFIRMED') {
    bg = [16, 185, 129]
    fg = [9, 9, 9]
  } else if (normalized === 'REJECTED') {
    bg = [239, 68, 68]
    fg = [255, 255, 255]
  }

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(8)
  const labelWidth = doc.getTextWidth(normalized)
  const pillW = Math.max(22, labelWidth + 8)
  const pillH = 6.5

  doc.setFillColor(...bg)
  doc.rect(rightX - pillW, topY, pillW, pillH, 'F')
  doc.setTextColor(...fg)
  doc.text(normalized, rightX - pillW / 2, topY + 4.4, { align: 'center' })
}

export async function exportRegistrationsPdf({
  registrations = [],
  tournamentTitle = 'All Tournaments',
  supabase,
  isSupabaseConfigured = false,
  bucketName = DEFAULT_BUCKET,
}) {
  if (!Array.isArray(registrations) || registrations.length === 0) {
    throw new Error('No matching registrations to export.')
  }

  // Prioritize Approved/Confirmed registrations first while preserving relative order
  const ordered = [...registrations].sort((a, b) => getStatusPriority(a) - getStatusPriority(b))

  const urlMap = await resolveEvidenceUrls({
    registrations: ordered,
    supabase,
    isSupabaseConfigured,
    bucketName,
  })

  // Load images concurrently in small batches to avoid browser connection stalls
  const loadedImages = new Map()
  const batchSize = 6
  for (let i = 0; i < ordered.length; i += batchSize) {
    const slice = ordered.slice(i, i + batchSize)
    await Promise.all(
      slice.map(async (reg, offset) => {
        const key = reg.id || reg.referenceId || `reg-${i + offset}`
        const imgUrl = urlMap.get(key)
        if (imgUrl) {
          const data = await loadImageAsDataUrl(imgUrl)
          if (data) loadedImages.set(key, data)
        }
      })
    )
  }

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
  const pageW = 210
  const pageH = 297
  const margin = 12
  const contentW = pageW - margin * 2
  const totalPages = Math.ceil(ordered.length / 2)
  const exportedAt = new Date().toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  })

  for (let idx = 0; idx < ordered.length; idx += 1) {
    const pageIndex = Math.floor(idx / 2)
    const slotOnPage = idx % 2

    if (idx > 0 && slotOnPage === 0) {
      doc.addPage()
    }

    // Crisp Page 1 Header
    if (pageIndex === 0 && slotOnPage === 0) {
      doc.setFillColor(9, 9, 9)
      doc.rect(0, 0, pageW, 34, 'F')
      doc.setFillColor(245, 197, 24)
      doc.rect(0, 0, pageW, 2.5, 'F')

      doc.setFont('helvetica', 'bold')
      doc.setFontSize(16)
      doc.setTextColor(245, 197, 24)
      doc.text('MJ ESPORTS', margin, 12.5)

      doc.setFontSize(10)
      doc.setTextColor(255, 255, 255)
      const safeTitle = String(tournamentTitle || 'All Tournaments').toUpperCase()
      doc.text(safeTitle, margin, 20, { maxWidth: 120 })

      doc.setFont('helvetica', 'normal')
      doc.setFontSize(8.5)
      doc.setTextColor(163, 163, 163)
      doc.text(`EXPORTED: ${exportedAt}`, pageW - margin, 12.5, { align: 'right' })

      doc.setFont('helvetica', 'bold')
      doc.setFontSize(9.5)
      doc.setTextColor(245, 197, 24)
      doc.text(`TOTAL REGISTERED: ${ordered.length}`, pageW - margin, 20, { align: 'right' })

      doc.setDrawColor(39, 39, 42)
      doc.line(margin, 28, pageW - margin, 28)
    }

    // Card Geometry (2 players per page, zero cutoff)
    const topStart = pageIndex === 0 ? 40 : 14
    const cardH = pageIndex === 0 ? 116 : 128
    const cardGap = 8
    const cardY = topStart + slotOnPage * (cardH + cardGap)

    const reg = ordered[idx]
    const key = reg.id || reg.referenceId || `reg-${idx}`
    const imgObj = loadedImages.get(key) || null

    // Outer Card
    doc.setFillColor(20, 20, 20)
    doc.setDrawColor(48, 48, 54)
    doc.setLineWidth(0.4)
    doc.rect(margin, cardY, contentW, cardH, 'FD')

    // Left gold accent bar
    doc.setFillColor(245, 197, 24)
    doc.rect(margin, cardY, 1.8, cardH, 'F')

    // Card Header Strip
    const innerX = margin + 6
    const innerRight = margin + contentW - 5
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(11)
    doc.setTextColor(245, 197, 24)
    doc.text(`SLOT #${String(idx + 1).padStart(2, '0')}`, innerX, cardY + 9)

    drawStatusBadge(doc, reg.status || 'Pending', innerRight, cardY + 4.2)

    // Player Metadata Grid
    const metaY1 = cardY + 17
    const metaY2 = cardY + 28
    const col2X = innerX + 92

    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7.5)
    doc.setTextColor(163, 163, 163)
    doc.text('TEAM / IGN', innerX, metaY1)
    doc.text('FREE FIRE UID', col2X, metaY1)

    doc.setFont('helvetica', 'bold')
    doc.setFontSize(10)
    doc.setTextColor(255, 255, 255)
    doc.text(String(reg.teamName || reg.captainName || 'Unknown').slice(0, 34), innerX, metaY1 + 4.5)
    doc.setTextColor(245, 197, 24)
    doc.text(String(reg.freeFireUid || 'N/A'), col2X, metaY1 + 4.5)

    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7.5)
    doc.setTextColor(163, 163, 163)
    doc.text('CAPTAIN NAME', innerX, metaY2)
    doc.text('TOURNAMENT', col2X, metaY2)

    doc.setFont('helvetica', 'bold')
    doc.setFontSize(9.5)
    doc.setTextColor(228, 228, 231)
    doc.text(String(reg.captainName || 'Player').slice(0, 34), innerX, metaY2 + 4.5)
    doc.text(String(reg.tournamentTitle || 'Tournament').slice(0, 34), col2X, metaY2 + 4.5)

    // Screenshot Container
    const boxX = innerX
    const boxY = cardY + 37
    const boxW = contentW - 11
    const boxH = cardH - 42

    doc.setFillColor(9, 9, 9)
    doc.setDrawColor(39, 39, 42)
    doc.rect(boxX, boxY, boxW, boxH, 'FD')

    if (imgObj?.dataUrl) {
      const pad = 1.5
      const availW = boxW - pad * 2
      const availH = boxH - pad * 2
      const scale = Math.min(availW / imgObj.width, availH / imgObj.height)
      const drawW = imgObj.width * scale
      const drawH = imgObj.height * scale
      const drawX = boxX + (boxW - drawW) / 2
      const drawY = boxY + (boxH - drawH) / 2
      doc.addImage(imgObj.dataUrl, 'JPEG', drawX, drawY, drawW, drawH)
    } else {
      doc.setFont('helvetica', 'normal')
      doc.setFontSize(9)
      doc.setTextColor(113, 113, 122)
      doc.text('Screenshot unavailable', boxX + boxW / 2, boxY + boxH / 2 + 1, {
        align: 'center',
      })
    }

    // Page Footer
    if (slotOnPage === 1 || idx === ordered.length - 1) {
      doc.setFont('helvetica', 'normal')
      doc.setFontSize(7.5)
      doc.setTextColor(113, 113, 122)
      doc.text(
        `MJ ESPORTS • ${tournamentTitle} • Page ${pageIndex + 1} of ${totalPages}`,
        pageW / 2,
        pageH - 6,
        { align: 'center' }
      )
    }
  }

  const slug = slugifyTitle(tournamentTitle)
  const fileName = `MJ-ESPORTS-${slug}-registrations.pdf`
  doc.save(fileName)
  return { fileName, count: ordered.length }
}
