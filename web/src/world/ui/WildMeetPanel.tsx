import { WILD_WEATHER_LABELS, wildSky } from '../rpg/wildEncounter';
import { WildEncounterPanel, type WildEncounterPanelProps } from './WildEncounterPanel';
import './WildMeet.css';

/** The game keeps the same individual through battle, capture and storage. */
export function WildMeetPanel(props:WildEncounterPanelProps) {
  const {shiny,timeSlot,weather}=props.encounter;
  return <section className="wild-meet-panel" data-shiny={shiny||undefined}>
    {(shiny||weather)&&<div className="wild-meet-panel__sky">
      {shiny&&<strong>✦ 异色精灵</strong>}
      {weather&&<span>{WILD_WEATHER_LABELS[wildSky(timeSlot,weather)]}</span>}
    </div>}
    <WildEncounterPanel {...props}/>
  </section>;
}
