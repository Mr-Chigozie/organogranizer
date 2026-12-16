import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, X } from 'lucide-react'

const GAP = 14
const MARGIN = 12
const PADDING = 6

function findTarget(selector) {
  if (!selector) return null
  return [...document.querySelectorAll(selector)].find((element) => {
    const { width, height } = element.getBoundingClientRect()
    return width > 0 && height > 0
  }) || null
}

function measure(element) {
  const rect = element.getBoundingClientRect()
  const left = Math.max(rect.left - PADDING, 4)
  const top = Math.max(rect.top - PADDING, 4)
  return {
    left,
    top,
    width: Math.max(Math.min(rect.right + PADDING, window.innerWidth - 4) - left, 0),
    height: Math.max(Math.min(rect.bottom + PADDING, window.innerHeight - 4) - top, 0),
  }
}

function placeCard(spot, card, preferredSide) {
  const maxLeft = window.innerWidth - card.width - MARGIN
  const maxTop = window.innerHeight - card.height - MARGIN
  const clamp = (value, max) => Math.max(MARGIN, Math.min(value, max))
  if (!spot) return { left: clamp((window.innerWidth - card.width) / 2, maxLeft), top: clamp((window.innerHeight - card.height) / 2, maxTop) }
  const centredLeft = clamp(spot.left + spot.width / 2 - card.width / 2, maxLeft)
  const centredTop = clamp(spot.top + spot.height / 2 - card.height / 2, maxTop)
  const places = {
    bottom: { left: centredLeft, top: spot.top + spot.height + GAP },
    top: { left: centredLeft, top: spot.top - card.height - GAP },
    right: { left: spot.left + spot.width + GAP, top: centredTop },
    left: { left: spot.left - card.width - GAP, top: centredTop },
  }
  const fits = ({ left, top }) => left >= MARGIN && left <= maxLeft && top >= MARGIN && top <= maxTop
  const side = [preferredSide, 'bottom', 'top', 'right', 'left'].find((name) => name && fits(places[name]))
  return side ? places[side] : { left: centredLeft, top: Math.max(MARGIN, maxTop) }
}

export default function Tour({ steps, onNavigate, onClose }) {
  const [index, setIndex] = useState(0)
  const [layout, setLayout] = useState(null)
  const cardRef = useRef(null)
  const nextRef = useRef(null)
  const step = steps[index]
  const isLast = index === steps.length - 1

  // Follow the target every frame, so the highlight survives page changes, loading data, scrolling and resizing.
  useLayoutEffect(() => {
    onNavigate(step.page)
    let frame
    let scrolledTo = null
    let previous = ''
    const follow = () => {
      const element = findTarget(step.target)
      if (element && element !== scrolledTo) {
        element.scrollIntoView({ block: 'center', inline: 'center' })
        scrolledTo = element
      }
      if (cardRef.current) {
        const spot = element ? measure(element) : null
        const card = { width: cardRef.current.offsetWidth, height: cardRef.current.offsetHeight }
        const next = { spot, position: placeCard(spot, card, step.side) }
        const key = JSON.stringify(next)
        if (key !== previous) {
          previous = key
          setLayout(next)
        }
      }
      frame = requestAnimationFrame(follow)
    }
    frame = requestAnimationFrame(follow)
    return () => cancelAnimationFrame(frame)
  }, [step, onNavigate])

  useEffect(() => {
    nextRef.current?.focus({ preventScroll: true })
  }, [index])

  useEffect(() => {
    const opener = document.activeElement
    return () => { if (opener?.isConnected) opener.focus?.({ preventScroll: true }) }
  }, [])

  function goNext() {
    if (isLast) onClose()
    else setIndex(index + 1)
  }

  function handleKeyDown(event) {
    if (event.key === 'Escape') onClose()
    else if (event.key === 'ArrowRight' && !isLast) setIndex(index + 1)
    else if (event.key === 'ArrowLeft' && index > 0) setIndex(index - 1)
    else if (event.key === 'Tab') {
      const buttons = [...cardRef.current.querySelectorAll('button')]
      const current = buttons.indexOf(document.activeElement)
      event.preventDefault()
      buttons[(current + (event.shiftKey ? -1 : 1) + buttons.length) % buttons.length].focus()
    }
  }

  return (
    <div className="tour" onKeyDown={handleKeyDown}>
      {layout?.spot ? <div className="tour-spot" style={layout.spot} /> : <div className="tour-shade" />}
      <div
        ref={cardRef}
        className="tour-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="tour-title"
        aria-describedby="tour-body"
        style={layout ? layout.position : { opacity: 0 }}
      >
        <button type="button" className="tour-close" onClick={onClose} aria-label="Close tour"><X size={16} /></button>
        <span className="tour-count">{index + 1} of {steps.length}</span>
        <h2 id="tour-title">{step.title}</h2>
        <p id="tour-body">{step.body}</p>
        <div className="tour-actions">
          {index > 0
            ? <button type="button" className="button button-outline" onClick={() => setIndex(index - 1)}><ArrowLeft size={14} /> Back</button>
            : <button type="button" className="button button-outline" onClick={onClose}>Skip tour</button>}
          <button type="button" ref={nextRef} className="button button-primary" onClick={goNext}>
            {isLast ? 'Finish' : 'Next'}{!isLast && <ArrowRight size={14} />}
          </button>
        </div>
      </div>
    </div>
  )
}
