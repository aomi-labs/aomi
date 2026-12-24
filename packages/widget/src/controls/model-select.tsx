"use client";

import { cn } from "@/lib/cn";
import { type FC } from "react";
import { useThread } from "@assistant-ui/react";
import { useControl } from "@aomi-labs/react";
import { Menu, MenuCaret, menuTriggerClass } from "@/ui/aomi/menu";
import {
  groupModelsByVendor,
  getVendorForModel,
  AUTO_MODEL_DESCRIPTION,
  AUTO_MODEL_LABEL,
  modelLabel,
  resolveAutoModel,
} from "./model-metadata";
import { AutoModeIcon } from "@/icons/auto-mode";
import { getVendorIcon } from "@/icons/vendor-map";

export type ModelSelectProps = {
  className?: string;
  placeholder?: string;
};

export const ModelSelect: FC<ModelSelectProps> = ({
  className,
  placeholder = "Select model",
}) => {
  const { state, getAvailableModels, getCurrentThreadControl, onModelSelect } =
    useControl();
  // A selector, not the whole runtime: re-render when the run state flips, not on every streamed event.
  const isRunning = useThread((thread) => thread.isRunning);

  const threadControl = getCurrentThreadControl();
  const rawSelected = threadControl.model;
  const modelMode =
    threadControl.modelMode ?? (rawSelected === null ? "auto" : "manual");
  const models = state.availableModels;

  const autoBackendModel = resolveAutoModel(models);
  const isAuto = modelMode === "auto";
  const selectedModel = isAuto
    ? autoBackendModel
    : (rawSelected ?? state.defaultModel ?? models[0]);

  // Until the catalog arrives, show this chat's choice (or Auto) as a quiet,
  // inert trigger so the composer doesn't flash a loading label.
  if (models.length === 0) {
    const failed = state.modelsLoading === false;
    return (
      <button
        type="button"
        aria-disabled={!failed}
        aria-busy={!failed}
        onClick={failed ? () => void getAvailableModels() : undefined}
        title={failed ? "Couldn't load models. Click to retry." : undefined}
        className={cn(
          menuTriggerClass("ghost"),
          !failed && "cursor-default hover:bg-transparent",
          className,
        )}
      >
        {isAuto ? <AutoModeIcon className="size-4 shrink-0" /> : null}
        <span className="truncate">
          {isAuto || !rawSelected ? AUTO_MODEL_LABEL : modelLabel(rawSelected)}
        </span>
        <MenuCaret />
      </button>
    );
  }

  const groups = groupModelsByVendor(models);

  // Display label for the trigger button
  const triggerLabel = isAuto
    ? AUTO_MODEL_LABEL
    : selectedModel
      ? modelLabel(selectedModel)
      : placeholder;

  const handleSelect = (model: string) => {
    if (isRunning) return;
    void onModelSelect(model, { mode: "manual" }).catch((err) => {
      console.error("[ModelSelect] onModelSelect failed:", err);
    });
  };

  const handleAutoSelect = () => {
    if (!autoBackendModel || isRunning) return;
    void onModelSelect(autoBackendModel, { mode: "auto" }).catch((err) => {
      console.error("[ModelSelect] auto onModelSelect failed:", err);
    });
  };

  const icon = (model: string) => {
    const vendor = getVendorForModel(model);
    const VendorIcon = getVendorIcon(vendor.id);
    return VendorIcon ? (
      <VendorIcon className="size-4 shrink-0" />
    ) : (
      <span className="type-label">{vendor.abbr}</span>
    );
  };

  return (
    <Menu
      look="ghost"
      label={`Model: ${triggerLabel}`}
      className={className}
      disabled={isRunning}
      search="models"
      value={isAuto ? "auto" : (selectedModel ?? "")}
      trigger={
        <>
          {isAuto ? (
            <AutoModeIcon className="size-4 shrink-0" />
          ) : selectedModel ? (
            icon(selectedModel)
          ) : null}
          <span className="truncate">{triggerLabel}</span>
        </>
      }
      groups={[
        {
          options: [
            {
              id: "auto",
              label: AUTO_MODEL_LABEL,
              detail: AUTO_MODEL_DESCRIPTION,
              leading: <AutoModeIcon />,
            },
          ],
        },
        ...groups.map((group) => ({
          label: group.vendor.label,
          options: group.models.map((model) => ({
            id: model,
            label: modelLabel(model),
            keywords: `${group.vendor.label} ${model}`,
            leading: icon(model),
          })),
        })),
      ]}
      onChange={(id) => (id === "auto" ? handleAutoSelect() : handleSelect(id))}
    />
  );
};
