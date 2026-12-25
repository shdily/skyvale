import { useState } from 'react';
import { navigate } from '@/app/router';
import { useGameState } from '@/app/gameState';
import { Button } from '@/ui/components';
import { TopBar } from '@/ui/TopBar';
import { islandByChapterId } from '@/world/graph/worldContent';
import { knowledgeById, missingKnowledge, type KnowledgeId } from '@/world/learning/knowledge';
import type { SelfCheckQuestion } from '@/shared/types';

interface GraphCourseData {
  id: string;
  title: string;
  goal: string;
  knowledgeNode: KnowledgeId;
  sections: { heading: string; body: string }[];
  selfCheck: SelfCheckQuestion[];
}

const packages = import.meta.glob<GraphCourseData>('../../../../shared/content/courses/*.json', { import: 'default', eager: true });

export function graphCourseById(id: string): GraphCourseData | undefined {
  const course = packages[`../../../../shared/content/courses/${id}.json`];
  return course?.knowledgeNode && course.sections ? course : undefined;
}

export function GraphCourse({ course }: { course: GraphCourseData }) {
  const [chosen, setChosen] = useState<number>();
  const game = useGameState();
  const question = course.selfCheck[0];
  const node = knowledgeById(course.knowledgeNode)!;
  const station = islandByChapterId(node.stationChapter)!;
  const prerequisite = missingKnowledge(node.prerequisites, game.knowledge);
  return <div className="chapter"><TopBar /><main className="chapter__empty"><article className="chapter__empty-card glass">
    <h1>{course.title}</h1>
    <p>{course.goal}</p>
    {course.sections.map(section => <section key={section.heading}><h2>{section.heading}</h2><p>{section.body}</p></section>)}
    <fieldset className="knowledge-trial__choices">
      <legend>{question.prompt}</legend>
      <div>{question.options.map((option, index) => <Button key={option} type="button" variant={index === chosen ? 'primary' : 'ghost'}
        aria-pressed={index === chosen} onClick={() => setChosen(index)}>{option}</Button>)}</div>
    </fieldset>
    {chosen !== undefined && <p role="status">{chosen === question.answer ? question.explain : '再按课程中的评价步骤判断一次。'}</p>}
    {prerequisite && <p>试炼前置&nbsp;<a href={`#/chapter/${prerequisite.stationChapter}`}>{prerequisite.title}</a></p>}
    <Button onClick={() => navigate(`/world?node=${station.id}`)}>前往{station.stationName}试炼</Button>
    <p><a href={`#/atlas/${course.id}`}>阅读知识卡、公式与案例</a></p>
  </article></main></div>;
}
