import {
  Button,
  ListRow,
  Screen,
  Segmented,
  Sheet,
  TextArea,
  TextField,
  useFieldTheme,
} from "@scopesnap/ui-native";
import { router } from "expo-router";
import { FileText, Mic, Ruler } from "lucide-react-native";
import { useState, type ReactNode } from "react";
import { Text } from "react-native";
import { measurementAccepted, measurementUnits, type MeasurementUnit } from "./decisions";
export type RecorderPanel = "tools" | "note" | "measurement";

export function leaveRecorder() {
  if (router.canGoBack()) {
    router.back();
  } else {
    router.replace("/capture");
  }
}

export function RecorderGuard({
  title = "Capture",
  message,
  busy,
  children,
}: {
  title?: string;
  message: string;
  busy?: boolean;
  children?: ReactNode;
}) {
  return (
    <Screen title={title} onBack={leaveRecorder} scroll safeBottom>
      <Text
        accessibilityLiveRegion="polite"
        accessibilityState={{ busy }}
        className="font-sans text-base text-muted"
      >
        {message}
      </Text>
      {children}
    </Screen>
  );
}

const unitOptions = measurementUnits.map((value) => ({ value, label: value }));

export function RecorderTools({
  panel,
  onPanel,
  onVoice,
  onNote,
  onMeasurement,
}: {
  panel: RecorderPanel | null;
  onPanel: (panel: RecorderPanel | null) => void;
  onVoice: () => void;
  onNote: (note: string) => boolean;
  onMeasurement: (measurement: string, unit: MeasurementUnit) => boolean;
}) {
  const theme = useFieldTheme();
  const [note, setNote] = useState("");
  const [measurement, setMeasurement] = useState("");
  const [unit, setUnit] = useState<MeasurementUnit>("ft");
  const [error, setError] = useState("");
  const savedError = "This entry couldn’t be saved on this phone.";
  const open = (next: RecorderPanel | null) => {
    setError("");
    onPanel(next);
  };
  const close = () => open(null);
  const save = (commit: () => boolean, clear: () => void) => {
    if (commit()) {
      clear();
      close();
    } else {
      setError(savedError);
    }
  };

  if (panel === "tools") {
    return (
      <Sheet title="Capture tools" onClose={close}>
        <ListRow
          title="Voice note"
          detail="Record audio without video"
          leading={<Mic color={theme.ink} size={20} />}
          onPress={() => {
            close();
            onVoice();
          }}
        />
        <ListRow
          title="Note"
          leading={<FileText color={theme.ink} size={20} />}
          onPress={() => open("note")}
        />
        <ListRow
          title="Measurement"
          leading={<Ruler color={theme.ink} size={20} />}
          onPress={() => open("measurement")}
        />
      </Sheet>
    );
  }

  if (panel === "note") {
    return (
      <Sheet
        title="Add a note"
        onClose={close}
        footer={
          <Button
            label="Save note"
            onPress={() => {
              if (!note.trim()) {
                setError("Enter a note.");
                return;
              }
              save(
                () => onNote(note),
                () => setNote(""),
              );
            }}
          />
        }
      >
        <TextArea
          label="Note"
          value={note}
          onChangeText={(text) => {
            setNote(text);
            setError("");
          }}
          placeholder="What did you see?"
          error={error || undefined}
        />
      </Sheet>
    );
  }

  if (panel === "measurement") {
    return (
      <Sheet
        title="Add a measurement"
        onClose={close}
        footer={
          <Button
            label="Save measurement"
            onPress={() => {
              if (!measurementAccepted(measurement.trim())) {
                setError("Enter a decimal such as 12 or 12.5.");
                return;
              }
              save(
                () => onMeasurement(measurement, unit),
                () => setMeasurement(""),
              );
            }}
          />
        }
      >
        <TextField
          label="Measurement"
          value={measurement}
          onChangeText={(text) => {
            setMeasurement(text);
            setError("");
          }}
          placeholder="12.5"
          error={error || undefined}
        />
        <Text className="font-sans text-sm text-foreground">Unit</Text>
        <Segmented value={unit} options={unitOptions} onChange={setUnit} />
      </Sheet>
    );
  }

  return null;
}
