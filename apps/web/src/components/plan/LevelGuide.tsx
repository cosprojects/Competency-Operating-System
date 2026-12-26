type LevelGuideProps = {
  descriptors: Record<"1" | "2" | "3" | "4", string>;
  focused: boolean;
};

export function LevelGuide({ descriptors, focused }: LevelGuideProps) {
  const levels: Array<"1" | "2" | "3" | "4"> = ["1", "2", "3", "4"];

  return (
    <div className="level-guide">
      {focused ? <span className="level-guide__label">Выбрано на схеме</span> : null}
      <details>
        <summary>Сравнить уровни</summary>
        <ol>
          {levels.map((level) => (
            <li key={level}>
              <span>{level}</span> {descriptors[level]}
            </li>
          ))}
        </ol>
      </details>
    </div>
  );
}
