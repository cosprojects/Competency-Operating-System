import type { PreviewGraph } from "@/lib/onboarding";
import styles from "./ProfessionPreviewMap.module.css";

function GraphNode({ title }: { title: string }) {
  return (
    <span className={styles.node} data-graph-node>
      {title}
    </span>
  );
}

function Connector({ vertical = false }: { vertical?: boolean }) {
  return (
    <svg
      className={vertical ? styles.chainLine : styles.forkLines}
      viewBox={vertical ? "0 0 100 24" : "0 0 100 30"}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <path
        d={
          vertical
            ? "M50 0V24"
            : "M50 0V8Q50 15 43 15H31Q24 15 24 22V30M50 0V8Q50 15 57 15H69Q76 15 76 22V30"
        }
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

/**
 * Мини-схема строится только по связям `prerequisites` из опубликованного
 * пакета. Развилка, цепочка и пара различаются раскладкой, но используют один
 * и тот же набор реальных узлов; fallback не рисует стрелки.
 */
export function ProfessionPreviewMap({ graph }: { graph: PreviewGraph }) {
  const [first, second, third] = graph.nodes;

  if (graph.kind === "empty") {
    return (
      <div className={styles.root}>
        <p className={styles.caption}>{graph.label}</p>
        <p className={styles.empty}>В профессии пока нет компетенций для предпросмотра.</p>
      </div>
    );
  }

  return (
    <div className={styles.root}>
      <p className={styles.caption}>{graph.label}</p>
      <figure className={styles.figure} role="img" aria-label={graph.accessibleLabel}>
        <div className={styles.nodes} aria-hidden="true">
          {graph.kind === "fork" && first && second && third ? (
            <div className={styles.fork}>
              <span className={`${styles.node} ${styles.forkRoot}`} data-graph-node>
                {first.title}
              </span>
              <div className={styles.forkBranch}>
                <Connector />
                <div className={styles.forkChildren}>
                  <span className={`${styles.node} ${styles.childNode}`} data-graph-node>
                    {second.title}
                  </span>
                  <span className={`${styles.node} ${styles.childNode}`} data-graph-node>
                    {third.title}
                  </span>
                </div>
              </div>
            </div>
          ) : null}

          {graph.kind === "chain" && first && second && third ? (
            <div className={styles.chain}>
              <span className={`${styles.node} ${styles.chainNode}`} data-graph-node>
                {first.title}
              </span>
              <Connector vertical />
              <span className={`${styles.node} ${styles.chainNode}`} data-graph-node>
                {second.title}
              </span>
              <Connector vertical />
              <span className={`${styles.node} ${styles.chainNode}`} data-graph-node>
                {third.title}
              </span>
            </div>
          ) : null}

          {graph.kind === "pair" && first && second ? (
            <div className={styles.chain}>
              <span className={`${styles.node} ${styles.chainNode}`} data-graph-node>
                {first.title}
              </span>
              <Connector vertical />
              <span className={`${styles.node} ${styles.chainNode}`} data-graph-node>
                {second.title}
              </span>
            </div>
          ) : null}

          {graph.kind === "list" ? (
            <div className={styles.list}>
              {graph.nodes.map((node) => (
                <GraphNode key={node.id} title={node.title} />
              ))}
            </div>
          ) : null}
        </div>
      </figure>
      {graph.kind === "list" ? (
        <p className={styles.fallbackNote}>
          Связи между компетенциями в этом пакете пока не подтверждены. Открой полную схему,
          чтобы увидеть весь состав профессии.
        </p>
      ) : null}
    </div>
  );
}
