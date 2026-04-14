Use the mendix-pluggable-widget skill to wrap this React clock component as a Mendix pluggable widget. Make timezone and seconds mode configurable as widget properties. Create source in C:\Mendix Projects\CobolApp\myPluggableWidgets\AnalogClock

Convert all Tailwind CSS classes to plain CSS — do NOT use Tailwind in the widget.

```tsx
import { useCallback, useEffect, useRef, useState } from "react"

type SecondsMode = "smooth" | "tick1" | "tick2" | "highFreq"

interface ClockProps {
  timeZone?: string
  initialSecondsMode?: SecondsMode
}

export function Clock({
  timeZone = "UTC",
  initialSecondsMode = "smooth",
}: ClockProps) {
  const [time, setTime] = useState(new Date())
  const [secondsMode] = useState<SecondsMode>(initialSecondsMode)

  const hourHandRef = useRef<HTMLDivElement>(null)
  const minuteHandRef = useRef<HTMLDivElement>(null)
  const secondHandContainerRef = useRef<HTMLDivElement>(null)

  const updateClockHands = useCallback(() => {
    const now = new Date()
    const displayTime = new Date(now.toLocaleString("en-US", { timeZone }))
    setTime(displayTime)

    const hours = displayTime.getHours() % 12
    const minutes = displayTime.getMinutes()
    const seconds = displayTime.getSeconds()
    const milliseconds = displayTime.getMilliseconds()

    const hoursDeg = hours * 30 + (minutes / 60) * 30
    const minutesDeg = minutes * 6 + (seconds / 60) * 0.1

    if (hourHandRef.current) hourHandRef.current.style.transform = `rotate(${hoursDeg}deg)`
    if (minuteHandRef.current) minuteHandRef.current.style.transform = `rotate(${minutesDeg}deg)`

    let secAngle = 0
    switch (secondsMode) {
      case "tick1": secAngle = seconds * 6; break
      case "tick2": secAngle = Math.floor((seconds * 1000 + milliseconds) / 500) * 3; break
      case "highFreq": secAngle = ((seconds * 1000 + milliseconds) / 125) * 0.75; break
      case "smooth": default: secAngle = seconds * 6 + (milliseconds / 1000) * 6; break
    }
    if (secondHandContainerRef.current) secondHandContainerRef.current.style.transform = `rotate(${secAngle}deg)`
  }, [secondsMode, timeZone])

  useEffect(() => {
    updateClockHands()
    const interval = setInterval(updateClockHands, 60000)
    let frameId: number
    const animate = () => { updateClockHands(); frameId = requestAnimationFrame(animate) }
    animate()
    return () => { clearInterval(interval); cancelAnimationFrame(frameId) }
  }, [updateClockHands])

  const months = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"]
  const dateDisplay = `${months[time.getMonth()]} ${time.getDate()}`

  const marks: JSX.Element[] = []
  for (let i = 0; i < 60; i++) {
    if (i % 5 === 0) {
      const hourIndex = i / 5
      const angle = (i * 6 * Math.PI) / 180
      const left = 175 + Math.sin(angle) * 145 - 15
      const top = 175 - Math.cos(angle) * 145 - 10
      marks.push(<div key={`num-${i}`} className="clock-hour-number" style={{ left: `${left}px`, top: `${top}px` }}>{hourIndex === 0 ? "12" : hourIndex.toString()}</div>)
    } else {
      marks.push(<div key={`mark-${i}`} className="clock-minute-mark" style={{ transformOrigin: "center 165px", transform: `rotate(${i * 6}deg)` }} />)
    }
  }

  return (
    <div className="clock-wrapper">
      <div className="clock-container">
        <div className="clock-face">
          <div className="clock-ring clock-ring-inner" />
          <div className="clock-ring clock-ring-outer" />
          {marks}
          <div ref={hourHandRef} className="clock-hand-hour" />
          <div ref={minuteHandRef} className="clock-hand-minute" />
          <div ref={secondHandContainerRef} className="clock-hand-second-container">
            <div className="clock-hand-second" />
            <div className="clock-hand-second-tail" />
          </div>
          <div className="clock-center-cap" />
          <div className="clock-date">{dateDisplay}</div>
          <div className="clock-timezone">{timeZone}</div>
        </div>
      </div>
    </div>
  )
}
```

The CSS classes used above (clock-wrapper, clock-face, etc.) need to be created as plain CSS in the widget stylesheet. Here are the styles:

```css
.clock-wrapper { position: relative; display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 1rem; }
.clock-container { position: relative; z-index: 10; margin-top: 1.25rem; display: flex; height: 350px; width: 350px; align-items: center; justify-content: center; }
.clock-face { position: relative; z-index: 20; height: 350px; width: 350px; overflow: hidden; border-radius: 50%; background-color: rgba(255,255,255,0.03); background-image: linear-gradient(-75deg, rgba(255,255,255,0.01), rgba(255,255,255,0.04), rgba(255,255,255,0.01)); backdrop-filter: blur(1px); box-shadow: inset 0 0.4em 0.4em rgba(0,0,0,0.1), inset 0 -0.4em 0.4em rgba(255,255,255,0.2), 10px 5px 10px rgba(0,0,0,0.1), 10px 20px 20px rgba(0,0,0,0.02), 10px 55px 50px rgba(0,0,0,0.02); }
.clock-ring { pointer-events: none; position: absolute; border-radius: 50%; border: 1px solid currentColor; opacity: 0.6; box-shadow: 0 0 10px rgba(255,255,255,0.5); }
.clock-ring-inner { top: 0; left: 0; z-index: 10; height: 350px; width: 350px; }
.clock-ring-outer { top: -3px; left: -3px; z-index: 10; height: 356px; width: 356px; }
.clock-hour-number { pointer-events: none; position: absolute; z-index: 15; height: 20px; width: 30px; text-align: center; line-height: 20px; font-size: 16px; font-weight: 400; user-select: none; text-shadow: 0 1px 1px rgba(255,255,255,0.2); }
.clock-minute-mark { position: absolute; top: 10px; left: 175px; height: 10px; width: 1px; background-color: rgba(80,80,80,0.5); }
.clock-hand-hour { position: absolute; bottom: 175px; left: 175px; z-index: 20; margin-left: -3px; height: 70px; width: 6px; border-radius: 3px; background-color: rgba(50,50,50,0.9); box-shadow: 0 0 5px rgba(0,0,0,0.3); transform-origin: center bottom; will-change: transform; }
.clock-hand-minute { position: absolute; bottom: 175px; left: 175px; z-index: 20; margin-left: -2px; height: 100px; width: 4px; border-radius: 2px; background-color: rgba(50,50,50,0.9); box-shadow: 0 0 5px rgba(0,0,0,0.3); transform-origin: center bottom; will-change: transform; }
.clock-hand-second-container { position: absolute; top: 55px; left: 174px; z-index: 20; height: 120px; width: 2px; transform-origin: 1px 120px; will-change: transform; }
.clock-hand-second { position: absolute; bottom: 0; left: 0; height: 120px; width: 2px; background-color: rgba(255,107,0,1); box-shadow: 0 0 5px rgba(255,107,0,0.5); }
.clock-hand-second-tail { position: absolute; bottom: -14px; left: -2px; height: 14px; width: 6px; border-radius: 0 0 4px 4px; background-color: rgba(255,107,0,1); box-shadow: 0 0 5px rgba(255,107,0,0.5); }
.clock-center-cap { pointer-events: none; position: absolute; top: 157px; left: 157px; z-index: 20; height: 36px; width: 36px; border-radius: 50%; backdrop-filter: blur(2px); background-color: rgba(255,255,255,0.35); box-shadow: 0 0 20px rgba(255,255,255,0.4), inset 0 0 8px rgba(255,255,255,0.6); }
.clock-date { pointer-events: none; position: absolute; bottom: 115px; left: 105px; z-index: 10; width: 140px; text-align: center; font-size: 0.75rem; font-weight: 600; line-height: 1; user-select: none; opacity: 0.6; }
.clock-timezone { pointer-events: none; position: absolute; bottom: 90px; left: 105px; z-index: 10; width: 140px; text-align: center; font-size: 0.75rem; line-height: 1; user-select: none; opacity: 0.6; }
```
