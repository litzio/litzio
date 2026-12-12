import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { SelectControl } from "../components/ui/settings.tsx";
import { i18n } from "../i18n.ts";
import { info, QueryError, type Info, type Preset, type Source } from "./api.ts";
import { problem, useProgress } from "./useSeries.ts";
import "./viewer.css";
import { Charts } from "./Charts.tsx";

type Props = Source & { initial: Info };

export default function Viewer({ client, path, initial }: Props) {
  useTranslation();
  const [manual, setManual] = useState(() => new Map<string, string>());
  const [current, setCurrent] = useState<{ initial: Info; timeColumn?: string; preset?: Preset }>({ initial });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const source = useMemo(() => ({ client, path, timeColumn: current.timeColumn }), [client, path, current]);
  const { snapshot, error: failure } = useProgress(source, current.initial);
  const { axis, signals } = snapshot.groups[0];

  async function changeAxis(name: string, preset?: Preset) {
    setError("");
    setLoading(true);
    const timeColumn = name === initial.groups[0].axis.name ? undefined : name;
    try {
      const next = await info(source, timeColumn);
      if (preset && next.receipt.revision !== snapshot.receipt.revision) throw new QueryError("changed", "changed");
      setCurrent({ initial: next, timeColumn, preset });
    } catch (e) {
      if (preset) throw e;
      setError(problem(e));
    } finally {
      setLoading(false);
    }
  }
  if (failure) return <div role="alert">{failure}</div>;
  return (
    <Charts
      key={axis.name}
      manual={manual}
      setManual={setManual}
      source={source}
      snapshot={snapshot}
      preset={current.preset}
      defaultAxis={initial.groups[0].axis.name}
      loading={loading}
      switchAxis={changeAxis}
      header={
        <>
          <label>
            {i18n.t("Time axis")}
            <SelectControl
              compact
              disabled={loading}
              value={axis.name}
              onValueChange={changeAxis}
              options={[axis, ...signals].map(({ name }) => ({ value: name, label: name }))}
            />
          </label>
          {error && <span role="alert">{error}</span>}
        </>
      }
    />
  );
}
