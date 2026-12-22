"use client";

import { cn } from "@/lib/cn";
import { useState, type FC } from "react";
import { useThread } from "@assistant-ui/react";
import { useControl } from "@aomi-labs/react";
import { Button } from "@/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/ui/popover";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandList,
  CommandInput,
} from "@/ui/command";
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
import {
  ControlMenuCheck,
  ControlSelectChevron,
  controlMenuCommandClass,
  controlMenuContentClass,
  controlMenuGroupClass,
  controlMenuIconClass,
  controlMenuItemClass,
  controlMenuListClass,
  composerSelectLabelClass,
  composerSelectTriggerClass,
  useControlMenuHighlight,
} from "./control-menu";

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
  const [open, setOpen] = useState(false);
  const { resetHighlight, commandHighlightProps } = useControlMenuHighlight();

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
      <Button
        variant="ghost"
        aria-disabled={!failed}
        aria-busy={!failed}
        onClick={failed ? () => void getAvailableModels() : undefined}
        title={failed ? "Couldn't load models. Click to retry." : undefined}
        className={cn(
          composerSelectTriggerClass,
          !failed && "cursor-default hover:bg-transparent",
          className,
        )}
      >
        <div className="flex items-center gap-px md:gap-1.5">
          {isAuto ? (
            <AutoModeIcon className="h-3 w-3 shrink-0 opacity-60" />
          ) : null}
          <span className={composerSelectLabelClass}>
            {isAuto || !rawSelected
              ? AUTO_MODEL_LABEL
              : modelLabel(rawSelected)}
          </span>
        </div>
        <ControlSelectChevron />
      </Button>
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
    setOpen(false);
    void onModelSelect(model, { mode: "manual" }).catch((err) => {
      console.error("[ModelSelect] onModelSelect failed:", err);
    });
  };

  const handleAutoSelect = () => {
    if (!autoBackendModel || isRunning) return;
    setOpen(false);
    void onModelSelect(autoBackendModel, { mode: "auto" }).catch((err) => {
      console.error("[ModelSelect] auto onModelSelect failed:", err);
    });
  };

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        resetHighlight();
      }}
    >
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          role="combobox"
          aria-label={`Model: ${triggerLabel}`}
          aria-expanded={open}
          disabled={isRunning}
          className={cn(
            composerSelectTriggerClass,
            isRunning && "cursor-not-allowed opacity-50",
            className,
          )}
        >
          <div className="flex items-center gap-px md:gap-1.5">
            {(() => {
              if (isAuto) {
                return <AutoModeIcon className="h-3 w-3 shrink-0 opacity-60" />;
              }
              if (selectedModel) {
                const vendor = getVendorForModel(selectedModel);
                const VIcon = getVendorIcon(vendor.id);
                if (VIcon)
                  return <VIcon className="h-3 w-3 shrink-0 opacity-60" />;
              }
              return null;
            })()}
            <span className={composerSelectLabelClass}>{triggerLabel}</span>
          </div>
          <ControlSelectChevron />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        side="bottom"
        sideOffset={4}
        avoidCollisions
        collisionPadding={8}
        className={controlMenuContentClass}
        onOpenAutoFocus={(e) => {
          if (window.matchMedia("(max-width: 767px)").matches) {
            e.preventDefault();
          }
        }}
      >
        <Command className={controlMenuCommandClass} {...commandHighlightProps}>
          <CommandInput placeholder="Search models..." />
          <CommandList className={controlMenuListClass}>
            <CommandEmpty>No models found.</CommandEmpty>

            {/* Auto mode — pinned at top */}
            <CommandGroup className={controlMenuGroupClass}>
              <CommandItem
                value="auto"
                data-chosen={isAuto}
                disabled={isRunning}
                onSelect={handleAutoSelect}
                className={controlMenuItemClass}
              >
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  <span className={controlMenuIconClass}>
                    <AutoModeIcon className="size-4" />
                  </span>
                  <div className="flex flex-col">
                    <span className="font-medium">{AUTO_MODEL_LABEL}</span>
                    <span className="text-aomi-muted type-label">
                      {AUTO_MODEL_DESCRIPTION}
                    </span>
                  </div>
                </div>
                <ControlMenuCheck selected={isAuto} />
              </CommandItem>
            </CommandGroup>

            {/* Vendor-grouped models */}
            {groups.map((group) => {
              const VendorIcon = getVendorIcon(group.vendor.id);
              return (
                <CommandGroup
                  key={group.vendor.id}
                  heading={group.vendor.label}
                  className={controlMenuGroupClass}
                >
                  {group.models.map((model) => (
                    <CommandItem
                      key={model}
                      value={model}
                      data-chosen={!isAuto && selectedModel === model}
                      disabled={isRunning}
                      onSelect={() => handleSelect(model)}
                      className={controlMenuItemClass}
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-2">
                        <span className={controlMenuIconClass}>
                          {VendorIcon ? (
                            <VendorIcon className="size-4" />
                          ) : (
                            <span className="type-label">
                              {group.vendor.abbr}
                            </span>
                          )}
                        </span>
                        <span className="truncate">{modelLabel(model)}</span>
                      </div>
                      <ControlMenuCheck
                        selected={!isAuto && selectedModel === model}
                      />
                    </CommandItem>
                  ))}
                </CommandGroup>
              );
            })}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
};
