import {
  Banner,
  Button,
  Card,
  Chip,
  ConfirmDialog,
  EmptyState,
  LoadingState,
  MoneyText,
  SectionHeader,
  Segmented,
  Sheet,
  TextField,
} from "@scopesnap/ui-native";
import { TRPCClientError } from "@trpc/client";
import { useLayoutEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { createMobileClient } from "@/lib/trpc";
import { measurementAccepted } from "./decisions";
import { canReadReviewEstimate, presentReviewEstimate } from "./review-presenter";
import { groupEstimateByRoom } from "./room-estimate";

type Props = {
  client: ReturnType<typeof createMobileClient>;
  projectId: string;
  canEdit: boolean;
  mock?: boolean;
  isCurrentCompany: () => boolean;
};

type ReadyEstimate = Extract<ReturnType<typeof presentReviewEstimate>, { kind: "ready" }>;
type Line = ReadyEstimate["lines"][number];
type PriceRead =
  | ReturnType<typeof presentReviewEstimate>
  | { kind: "loading" }
  | { kind: "error" };

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function EstimateRead({
  client,
  projectId,
  canEdit,
  mock = false,
  isCurrentCompany,
  onRetry,
}: Props & { onRetry: () => void }) {
  const [estimate, setEstimate] = useState<PriceRead>({ kind: "loading" });
  const [editing, setEditing] = useState<Line | null>(null);
  const [removing, setRemoving] = useState<Line | null>(null);
  const [adding, setAdding] = useState(false);
  const [editingRoom, setEditingRoom] = useState<{
    id: string;
    name: string;
    length: string | null;
    width: string | null;
    height: string | null;
    unit: string | null;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);

  useLayoutEffect(() => {
    const request = new AbortController();
    if (canReadReviewEstimate({ canEdit }) && isCurrentCompany()) {
      void client.estimates.forProject
        .query({ projectId }, { signal: request.signal })
        .then(
          (result) => {
            if (!request.signal.aborted && isCurrentCompany()) {
              setEstimate(presentReviewEstimate({ canEdit }, projectId, result));
            }
          },
          (error: unknown) => {
            if (!request.signal.aborted && isCurrentCompany()) {
              const code =
                error instanceof TRPCClientError ? error.data?.code : undefined;
              setEstimate({
                kind:
                  code === "UNAUTHORIZED" || code === "FORBIDDEN"
                    ? "unavailable"
                    : "error",
              });
            }
          },
        );
    }
    return () => request.abort();
  }, [canEdit, client, isCurrentCompany, projectId]);

  async function reload() {
    const result = await client.estimates.forProject.query({ projectId });
    if (isCurrentCompany()) {
      setEstimate(presentReviewEstimate({ canEdit }, projectId, result));
    }
  }

  async function run(action: () => Promise<unknown>) {
    if (busy || !isCurrentCompany()) return;
    setBusy(true);
    setFailed(null);
    try {
      await action();
      await reload();
    } catch {
      if (isCurrentCompany()) setFailed("The estimate could not be updated.");
    } finally {
      if (isCurrentCompany()) setBusy(false);
    }
  }

  if (estimate.kind === "loading")
    return <LoadingState label="Loading existing estimate" />;
  if (estimate.kind === "empty") {
    return (
      <EmptyState
        title="No estimate yet"
        detail="The itemized draft appears here after the video is processed."
      />
    );
  }
  if (estimate.kind === "unavailable") {
    return (
      <Banner
        title="Estimate access unavailable"
        detail="An estimator reviews pricing."
        tone="warning"
      />
    );
  }
  if (estimate.kind === "error") {
    return (
      <Banner
        title="Could not load the existing estimate"
        tone="danger"
        action={
          <Button label="Try estimate again" variant="secondary" onPress={onRetry} />
        }
      />
    );
  }

  const rooms = groupEstimateByRoom(estimate.sections, estimate.lines);
  const editable = estimate.draft && canEdit;
  return (
    <View className="gap-3">
      <Card>
        <Text className="font-sans text-sm text-muted">Quote #{estimate.number}</Text>
        <Text
          className="font-sans text-xl text-foreground"
          style={{ fontFamily: "Sora_600SemiBold" }}
        >
          {estimate.propertyAddress || "Address pending"}
        </Text>
        <Text className="font-sans text-sm text-muted">
          {formatDate(estimate.createdAt)}
        </Text>
        <MoneyText amount={estimate.total} currency={estimate.currencyCode} emphasis />
        {estimate.companyName ? (
          <Text className="font-sans text-sm text-muted">
            {[estimate.companyName, estimate.companyPhone, estimate.companyEmail]
              .filter(Boolean)
              .join(" · ")}
          </Text>
        ) : null}
      </Card>
      <SectionHeader
        title={estimate.title}
        detail={
          estimate.draft
            ? "AI draft. Edit, remove, or reprice lines before you save a version. Totals come from the server."
            : `Version ${estimate.number} · Saved estimate.`
        }
      />
      {mock ? (
        <Banner
          title="Sample estimate"
          tone="warning"
          detail="This draft comes from sample scope, not from your video. Do not send it to a customer."
        />
      ) : null}
      {estimate.needsLocation ? (
        <Banner
          title="Add a job address or service area"
          tone="warning"
          detail="Unmatched lines stay unpriced until the project address or company service area is set."
        />
      ) : estimate.rateLocality ? (
        <Banner
          title={`Regional rates for ${estimate.rateLocality}`}
          detail="Company price-book matches stay in place. Other lines use the selected finish level."
        />
      ) : null}
      {editable ? (
        <Segmented
          value={estimate.finishTier}
          options={[
            { value: "standard", label: "Standard" },
            { value: "high_end", label: "High end" },
          ]}
          onChange={(finishTier) =>
            void run(() =>
              client.estimates.setFinishTier.mutate({
                versionId: estimate.versionId,
                finishTier,
              }),
            )
          }
        />
      ) : null}
      {failed ? <Banner title={failed} tone="danger" /> : null}
      {rooms.map((room) => (
        <View key={room.id || "other"} className="gap-2">
          <SectionHeader
            title={room.name.toUpperCase()}
            detail={
              room.dimensionNote ??
              (room.lines[0]
                ? `Preliminary measured quantity ${room.lines[0].quantity} ${room.lines[0].unit}. Field verify prior to ordering.`
                : undefined)
            }
          />
          {room.dimensionsEstimated ? (
            <Chip label="Estimated room size" tone="warning" />
          ) : null}
          {editable && room.areaId ? (
            <Button
              label="Correct room size"
              variant="secondary"
              disabled={busy}
              onPress={() => setEditingRoom(room)}
            />
          ) : null}
          {room.lines.map((line) => (
            <Pressable
              key={line.id}
              disabled={!editable || busy}
              onPress={() => setEditing(line)}
            >
              <Card>
                <Text
                  className="font-sans text-base text-foreground"
                  style={{ fontFamily: "Inter_700Bold" }}
                >
                  {line.productName}
                </Text>
                <Text className="font-sans text-sm text-muted">{line.description}</Text>
                <LineStatBar
                  quantity={line.quantity}
                  unit={line.unit}
                  unitPrice={line.unitPrice}
                  currency={estimate.currencyCode}
                />
                {line.customerAmount === null ? (
                  <Chip label="Needs a price" tone="warning" />
                ) : (
                  <MoneyText amount={line.customerAmount} currency={estimate.currencyCode} />
                )}
                {line.requiresReview || line.optional || !line.selected ? (
                  <View className="flex-row flex-wrap gap-2">
                    {line.requiresReview ? (
                      <Chip label="Needs review" tone="warning" />
                    ) : null}
                    {line.optional ? <Chip label="Optional" /> : null}
                    {!line.selected ? <Chip label="Not included" /> : null}
                  </View>
                ) : null}
                {editable ? (
                  <Button
                    label="Remove line"
                    variant="secondary"
                    disabled={busy}
                    onPress={() => setRemoving(line)}
                  />
                ) : null}
              </Card>
            </Pressable>
          ))}
          <Card>
            {room.subtotal === null ? (
              <Chip label={`${room.name} has no prices yet`} tone="warning" />
            ) : (
              <AmountRow
                label={`${room.name} subtotal`}
                amount={room.subtotal}
                currency={estimate.currencyCode}
              />
            )}
          </Card>
        </View>
      ))}
      {editable ? (
        <Button
          label="Add line"
          variant="secondary"
          disabled={busy}
          onPress={() => setAdding(true)}
        />
      ) : null}
      <Card>
        <AmountRow
          label="Subtotal"
          amount={estimate.subtotal}
          currency={estimate.currencyCode}
        />
        <AmountRow label="Tax" amount={estimate.tax} currency={estimate.currencyCode} />
        <AmountRow
          label="Total"
          amount={estimate.total}
          currency={estimate.currencyCode}
          emphasis
        />
      </Card>
      {editingRoom ? (
        <RoomSizeSheet
          room={editingRoom}
          busy={busy}
          onClose={() => setEditingRoom(null)}
          onSave={(input) =>
            void run(async () => {
              await client.estimates.updateRoomDimensions.mutate({
                versionId: estimate.versionId,
                sectionId: editingRoom.id,
                ...input,
              });
              setEditingRoom(null);
            })
          }
        />
      ) : null}
      {editing ? (
        <LineSheet
          line={editing}
          busy={busy}
          onClose={() => setEditing(null)}
          onSave={(input) =>
            void run(async () => {
              await client.estimates.updateLine.mutate(input);
              setEditing(null);
            })
          }
        />
      ) : null}
      {adding && estimate.sections[0] ? (
        <AddLineSheet
          busy={busy}
          onClose={() => setAdding(false)}
          onSave={(input) =>
            void run(async () => {
              await client.estimates.addLine.mutate({
                versionId: estimate.versionId,
                sectionId: estimate.sections[0]!.id,
                ...input,
                priceBookItemId: null,
              });
              setAdding(false);
            })
          }
        />
      ) : null}
      {removing ? (
        <ConfirmDialog
          title="Remove this line?"
          detail="The line leaves this draft. Saved versions stay unchanged."
          label="Remove line"
          onClose={() => setRemoving(null)}
          onConfirm={() =>
            void run(async () => {
              await client.estimates.removeLine.mutate({ id: removing.id });
              setRemoving(null);
            })
          }
        />
      ) : null}
    </View>
  );
}

function RoomSizeSheet({
  room,
  busy,
  onClose,
  onSave,
}: {
  room: {
    name: string;
    length: string | null;
    width: string | null;
    height: string | null;
    unit: string | null;
  };
  busy: boolean;
  onClose: () => void;
  onSave: (input: { length: string; width: string; height: string; unit: string }) => void;
}) {
  const [length, setLength] = useState(room.length ?? "");
  const [width, setWidth] = useState(room.width ?? "");
  const [height, setHeight] = useState(room.height ?? "");
  const [unit, setUnit] = useState(room.unit ?? "ft");
  const [error, setError] = useState("");
  return (
    <Sheet title={`Correct ${room.name} size`} onClose={onClose}>
      <TextField label="Length" value={length} onChangeText={setLength} />
      <TextField label="Width" value={width} onChangeText={setWidth} />
      <TextField label="Height" value={height} onChangeText={setHeight} />
      <TextField label="Unit" value={unit} onChangeText={setUnit} />
      {error ? <Banner title={error} tone="danger" /> : null}
      <Button
        label="Save room size"
        busy={busy}
        onPress={() => {
          if (
            !measurementAccepted(length.trim()) ||
            !measurementAccepted(width.trim()) ||
            !measurementAccepted(height.trim())
          ) {
            setError("Enter decimals such as 12 or 12.5.");
            return;
          }
          onSave({
            length: length.trim(),
            width: width.trim(),
            height: height.trim(),
            unit: unit.trim() || "ft",
          });
        }}
      />
    </Sheet>
  );
}

function LineSheet({
  line,
  busy,
  onClose,
  onSave,
}: {
  line: Line;
  busy: boolean;
  onClose: () => void;
  onSave: (input: {
    id: string;
    productName: string;
    description: string;
    quantity: string;
    unit: string;
    selected: boolean;
    optional: boolean;
    priceBookItemId: string | null;
    unitPrice: string | null;
    discountKind: null;
    discountValue: null;
  }) => void;
}) {
  const [productName, setProductName] = useState(line.productName);
  const [description, setDescription] = useState(line.description);
  const [quantity, setQuantity] = useState(line.quantity);
  const [unit, setUnit] = useState(line.unit);
  const [unitPrice, setUnitPrice] = useState(line.unitPrice ?? "");
  return (
    <Sheet title="Edit line" onClose={onClose}>
      <TextField label="Product/Service" value={productName} onChangeText={setProductName} />
      <TextField
        label="Description"
        value={description}
        onChangeText={setDescription}
        multiline
      />
      <TextField label="Quantity" value={quantity} onChangeText={setQuantity} />
      <TextField label="Unit" value={unit} onChangeText={setUnit} />
      <TextField label="Unit price" value={unitPrice} onChangeText={setUnitPrice} />
      <Button
        label="Save line"
        busy={busy}
        onPress={() =>
          onSave({
            id: line.id,
            productName: productName.trim() || line.productName,
            description: description.trim() || line.description,
            quantity,
            unit,
            selected: line.selected,
            optional: line.optional,
            priceBookItemId: line.priceBookItemId,
            unitPrice: unitPrice.trim() || null,
            discountKind: null,
            discountValue: null,
          })
        }
      />
    </Sheet>
  );
}

function AddLineSheet({
  busy,
  onClose,
  onSave,
}: {
  busy: boolean;
  onClose: () => void;
  onSave: (input: { description: string; quantity: string; unit: string }) => void;
}) {
  const [description, setDescription] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [unit, setUnit] = useState("ea");
  return (
    <Sheet title="Add line" onClose={onClose}>
      <TextField label="Description" value={description} onChangeText={setDescription} />
      <TextField label="Quantity" value={quantity} onChangeText={setQuantity} />
      <TextField label="Unit" value={unit} onChangeText={setUnit} />
      <Button
        label="Add line"
        busy={busy}
        disabled={description.trim().length === 0}
        onPress={() =>
          onSave({ description: description.trim(), quantity, unit: unit.trim() || "ea" })
        }
      />
    </Sheet>
  );
}

function LineStatBar({
  quantity,
  unit,
  unitPrice,
  currency,
}: {
  quantity: string;
  unit: string;
  unitPrice: string | null;
  currency: string;
}) {
  return (
    <View
      accessibilityRole="summary"
      className="flex-row overflow-hidden rounded-md border border-border bg-surface-2"
    >
      <View className="min-h-12 flex-1 items-center justify-center gap-0.5 px-2 py-2">
        <Text className="font-sans text-[10px] text-muted">Quantity</Text>
        <Text
          className="font-sans text-xs text-foreground"
          style={{ fontFamily: "Inter_700Bold", fontVariant: ["tabular-nums"] }}
        >
          {quantity}
        </Text>
      </View>
      <View className="w-px bg-border" />
      <View className="min-h-12 flex-1 items-center justify-center gap-0.5 px-2 py-2">
        <Text className="font-sans text-[10px] text-muted">Unit</Text>
        <Text
          className="font-sans text-xs text-foreground"
          style={{ fontFamily: "Inter_700Bold" }}
        >
          {unit}
        </Text>
      </View>
      <View className="w-px bg-border" />
      <View className="min-h-12 flex-1 items-center justify-center gap-0.5 px-2 py-2">
        <Text className="font-sans text-[10px] text-muted">Unit price</Text>
        {unitPrice ? (
          <MoneyText amount={unitPrice} currency={currency} compact />
        ) : (
          <Text className="font-sans text-xs text-muted">—</Text>
        )}
      </View>
    </View>
  );
}

function AmountRow({
  label,
  amount,
  currency,
  emphasis,
}: Parameters<typeof MoneyText>[0] & { label: string }) {
  return (
    <View className="flex-row flex-wrap items-baseline justify-between gap-2">
      <Text className="font-sans text-base text-foreground">{label}</Text>
      <MoneyText amount={amount} currency={currency} emphasis={emphasis} />
    </View>
  );
}

export function PricedReview(props: Props) {
  const [generation, setGeneration] = useState(0);
  if (!canReadReviewEstimate({ canEdit: props.canEdit })) return null;
  return (
    <EstimateRead
      {...props}
      key={`${props.projectId}:${generation}`}
      onRetry={() => setGeneration((value) => value + 1)}
    />
  );
}
