import html2canvas from 'html2canvas'
import { jsPDF } from 'jspdf'
import {
  SCHEDULE_PDF_LAYOUT,
  buildSchedulePdfModel,
  getSchedulePdfFileName,
  paginateSchedulePdf
} from '../utils/schedulePdf.js'

const mixWithWhite = (color, whiteRatio = 0.78) => {
  const normalized = /^#[0-9A-F]{6}$/i.test(String(color || ''))
    ? String(color).slice(1)
    : 'E5E7EB'
  const channels = [0, 2, 4].map(offset => parseInt(
    normalized.slice(offset, offset + 2),
    16
  ))
  const mixed = channels.map(channel => Math.round(
    channel + ((255 - channel) * whiteRatio)
  ))
  return `#${mixed.map(channel => channel.toString(16).padStart(2, '0')).join('')}`
}

const createTextMeasurer = () => {
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d')

  return (text, { fontSize = 10, fontWeight = 400 } = {}) => {
    context.font = `${fontWeight} ${fontSize}px Arial, sans-serif`
    return context.measureText(String(text || '')).width
  }
}

const appendText = (parent, tagName, text, style = {}) => {
  const element = document.createElement(tagName)
  element.textContent = text
  Object.assign(element.style, style)
  parent.appendChild(element)
  return element
}

export const createSchedulePdfPageElement = (page, layout) => {
  const root = document.createElement('section')
  Object.assign(root.style, {
    position: 'relative',
    width: `${layout.pageWidth}px`,
    height: `${layout.pageHeight}px`,
    boxSizing: 'border-box',
    padding: `${layout.pagePadding}px`,
    color: '#111827',
    background: '#ffffff',
    fontFamily: 'Arial, Helvetica, sans-serif',
    overflow: 'hidden'
  })

  const header = document.createElement('header')
  Object.assign(header.style, {
    height: `${layout.headerHeight - layout.pagePadding}px`,
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 1fr) auto',
    alignItems: 'start',
    gap: '12px',
    borderBottom: '2px solid #1d4ed8'
  })
  const titleBlock = document.createElement('div')
  titleBlock.style.minWidth = '0'
  appendText(titleBlock, 'h1', page.title, {
    margin: '0',
    fontSize: `${layout.titleFontSize}px`,
    fontWeight: '800',
    lineHeight: '1.1',
    whiteSpace: 'nowrap'
  })
  appendText(
    titleBlock,
    'div',
    `Zakres: ${page.scheduleRangeLabel} · Grupy: ${page.selectedGroupsLabel}`,
    {
    marginTop: '4px',
    color: '#475569',
    fontSize: `${layout.metaFontSize}px`,
    fontWeight: '600',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap'
  })
  header.appendChild(titleBlock)
  appendText(header, 'div', `Dni na stronie: ${page.pageRangeLabel}`, {
    color: '#334155',
    fontSize: `${layout.metaFontSize}px`,
    fontWeight: '700',
    textAlign: 'right',
    whiteSpace: 'nowrap'
  })
  root.appendChild(header)

  const makeGrid = height => {
    const grid = document.createElement('div')
    Object.assign(grid.style, {
      display: 'grid',
      gridTemplateColumns: `${layout.nameColumnWidth}px repeat(${Math.max(1, page.dates.length)}, minmax(0, 1fr))`,
      height: `${height}px`
    })
    return grid
  }

  const dayHeader = makeGrid(layout.dayHeaderHeight)
  Object.assign(dayHeader.style, {
    borderRight: '1px solid #cbd5e1',
    borderBottom: '1px solid #94a3b8',
    borderLeft: '1px solid #cbd5e1'
  })
  appendText(dayHeader, 'div', 'Pracownik', {
    display: 'flex',
    alignItems: 'center',
    padding: '0 5px',
    boxSizing: 'border-box',
    color: '#334155',
    background: '#f1f5f9',
    fontSize: `${layout.headerFontSize}px`,
    fontWeight: '800',
    textTransform: 'uppercase'
  })
  if (page.dates.length) {
    page.dates.forEach(date => {
      const cell = document.createElement('div')
      Object.assign(cell.style, {
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexDirection: 'column',
        borderLeft: '1px solid #cbd5e1',
        background: date.isClosed
          ? '#fef2f2'
          : date.isWeekend ? '#fff7ed' : '#f8fafc',
        boxShadow: date.isClosed
          ? 'inset 0 0 0 1px #64748b'
          : 'none',
        fontSize: `${layout.headerFontSize}px`,
        lineHeight: '1.12'
      })
      appendText(cell, 'strong', date.weekdayLabel.toUpperCase(), {
        color: date.isWeekend ? '#9a3412' : '#475569',
        fontSize: `${layout.headerFontSize - 1}px`
      })
      appendText(cell, 'span', date.dateLabel, {
        marginTop: '1px',
        fontWeight: '800'
      })
      if (date.isClosed) {
        appendText(cell, 'span', 'Lokal nieczynny', {
          width: 'calc(100% - 4px)',
          marginTop: '2px',
          paddingTop: '1px',
          borderTop: '1px solid #64748b',
          boxSizing: 'border-box',
          color: '#7f1d1d',
          fontSize: `${Math.max(7, layout.headerFontSize - 1)}px`,
          fontWeight: '900',
          lineHeight: '1.05',
          textAlign: 'center',
          whiteSpace: 'nowrap'
        })
      }
      dayHeader.appendChild(cell)
    })
  } else {
    appendText(dayHeader, 'div', 'Brak dni w wybranym zakresie', {
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      borderLeft: '1px solid #cbd5e1',
      color: '#64748b',
      background: '#f8fafc',
      fontSize: `${layout.headerFontSize}px`
    })
  }
  root.appendChild(dayHeader)

  if (page.isEmpty) {
    appendText(root, 'div', 'Brak zapisanych pracowników i zmian w tym zakresie.', {
      padding: '36px 16px',
      border: '1px solid #cbd5e1',
      borderTop: '0',
      color: '#64748b',
      fontSize: '14px',
      textAlign: 'center'
    })
  } else {
    page.rows.forEach(row => {
      const grid = makeGrid(row.height)
      Object.assign(grid.style, {
        borderRight: '1px solid #cbd5e1',
        borderBottom: '1px solid #cbd5e1',
        borderLeft: '1px solid #cbd5e1'
      })
      const employeeCell = document.createElement('div')
      Object.assign(employeeCell.style, {
        display: 'flex',
        minWidth: '0',
        alignItems: 'center',
        justifyContent: 'center',
        flexDirection: 'column',
        padding: '2px 5px',
        boxSizing: 'border-box',
        color: row.kind === 'vacancies' ? '#991b1b' : '#111827',
        background: row.kind === 'vacancies' ? '#fff1f2' : '#ffffff',
        fontSize: `${layout.employeeFontSize}px`,
        fontWeight: '700',
        lineHeight: '1.05'
      })
      appendText(employeeCell, 'span', row.displayFirstName, {
        width: '100%',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        whiteSpace: 'nowrap'
      })
      appendText(employeeCell, 'span', row.displayLastName, {
        width: '100%',
        minHeight: `${layout.employeeFontSize}px`,
        marginTop: '1px',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        whiteSpace: 'nowrap'
      })
      grid.appendChild(employeeCell)

      page.dates.forEach(date => {
        const cell = document.createElement('div')
        Object.assign(cell.style, {
          display: 'flex',
          minWidth: '0',
          flexDirection: 'column',
          gap: `${layout.shiftGap}px`,
          padding: `2px ${layout.dayCellHorizontalPadding}px`,
          borderLeft: '1px solid #cbd5e1',
          boxSizing: 'border-box',
          background: date.isClosed
            ? '#fff7f7'
            : row.kind === 'vacancies'
            ? '#fffafa'
            : date.isWeekend ? '#fffdf8' : '#ffffff',
          boxShadow: date.isClosed
            ? 'inset 0 0 0 1px #cbd5e1'
            : 'none',
          overflow: 'hidden'
        })
        ;(row.cells?.[date.date] || []).forEach(entry => {
          const shift = document.createElement('div')
          Object.assign(shift.style, {
            minWidth: '0',
            padding: `2px ${layout.shiftHorizontalPadding}px`,
            borderLeft: `${layout.shiftAccentWidth}px solid ${entry.positionColor}`,
            borderRadius: '3px',
            boxSizing: 'border-box',
            color: '#111827',
            background: mixWithWhite(entry.positionColor),
            lineHeight: '1.15'
          })
          appendText(
            shift,
            'div',
            entry.displayPositionName,
            {
              overflow: 'hidden',
              fontSize: `${layout.positionFontSize}px`,
              fontWeight: '700',
              whiteSpace: 'nowrap'
            }
          )
          appendText(shift, 'div', entry.timeLabel, {
            marginTop: '1px',
            fontSize: `${page.timeFontSize}px`,
            fontWeight: '700',
            lineHeight: '1.05',
            whiteSpace: 'nowrap'
          })
          cell.appendChild(shift)
        })
        grid.appendChild(cell)
      })
      root.appendChild(grid)
    })
  }

  appendText(root, 'footer', `Strona ${page.pageNumber} z ${page.pagesCount}`, {
    position: 'absolute',
    right: `${layout.pagePadding}px`,
    bottom: '9px',
    color: '#64748b',
    fontSize: `${layout.metaFontSize}px`,
    fontWeight: '700'
  })
  return root
}

export const generateSchedulePdf = async ({
  schedule,
  days,
  employees,
  positions,
  groups,
  dateFrom,
  dateTo,
  includeAllGroups = true,
  selectedGroupIds = [],
  download = true
}) => {
  const model = buildSchedulePdfModel({
    schedule,
    days,
    employees,
    positions,
    groups,
    dateFrom,
    dateTo,
    includeAllGroups,
    selectedGroupIds
  })
  const pages = paginateSchedulePdf({
    model,
    measureText: createTextMeasurer()
  })
  if (document.fonts?.ready) await document.fonts.ready

  const pdf = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
    compress: true
  })

  for (let index = 0; index < pages.length; index += 1) {
    const frame = document.createElement('iframe')
    frame.setAttribute('aria-hidden', 'true')
    Object.assign(frame.style, {
      position: 'fixed',
      zIndex: '-2147483647',
      top: '0',
      left: '0',
      width: `${SCHEDULE_PDF_LAYOUT.pageWidth}px`,
      height: `${SCHEDULE_PDF_LAYOUT.pageHeight}px`,
      border: '0',
      background: '#ffffff',
      pointerEvents: 'none'
    })
    document.body.appendChild(frame)
    const frameDocument = frame.contentDocument
    Object.assign(frameDocument.documentElement.style, {
      width: `${SCHEDULE_PDF_LAYOUT.pageWidth}px`,
      height: `${SCHEDULE_PDF_LAYOUT.pageHeight}px`,
      margin: '0',
      overflow: 'hidden'
    })
    Object.assign(frameDocument.body.style, {
      width: `${SCHEDULE_PDF_LAYOUT.pageWidth}px`,
      height: `${SCHEDULE_PDF_LAYOUT.pageHeight}px`,
      margin: '0',
      overflow: 'hidden'
    })
    const pageElement = createSchedulePdfPageElement(
      pages[index],
      SCHEDULE_PDF_LAYOUT
    )
    frameDocument.body.appendChild(frameDocument.adoptNode(pageElement))

    try {
      await new Promise(resolve => requestAnimationFrame(() => (
        requestAnimationFrame(resolve)
      )))
      const canvas = await html2canvas(pageElement, {
        scale: 2,
        backgroundColor: '#ffffff',
        logging: false,
        useCORS: false,
        scrollX: 0,
        scrollY: 0
      })
      if (index > 0) pdf.addPage('a4', 'landscape')
      pdf.addImage(
        canvas.toDataURL('image/jpeg', 0.92),
        'JPEG',
        0,
        0,
        297,
        210,
        undefined,
        'FAST'
      )
    } finally {
      frame.remove()
    }
  }

  const fileName = getSchedulePdfFileName(model)
  if (download) pdf.save(fileName)

  return { pdf, fileName, model, pages }
}
