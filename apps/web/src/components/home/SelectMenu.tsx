"use client";

import { useEffect, useId, useRef, useState } from "react";
import { IconCheckCircle, IconChevronDown } from "@/components/icons";

export interface SelectOption {
  value: string;
  label: string;
}

/**
 * Компактный AXIONA-селект: триггер с шевроном и белое меню.
 * Клавиатура: стрелки, Home/End, Enter/Space, Escape, Tab; клик снаружи
 * закрывает. После выбора и Escape фокус возвращается на триггер.
 */
export function SelectMenu({
  options,
  value,
  onChange,
  disabled = false,
  ariaLabel,
}: {
  options: SelectOption[];
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  ariaLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const listId = useId();
  const selectedIndex = Math.max(
    0,
    options.findIndex((option) => option.value === value),
  );
  const selected = options.find((option) => option.value === value) ?? options[0];

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (rootRef.current?.contains(event.target as Node)) return;
      setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    optionRefs.current[activeIndex]?.focus();
  }, [open, activeIndex]);

  function openMenu(): void {
    if (disabled || options.length === 0) return;
    setActiveIndex(selectedIndex);
    setOpen(true);
  }

  function close(returnFocus = false): void {
    setOpen(false);
    if (returnFocus) triggerRef.current?.focus();
  }

  function select(index: number): void {
    const option = options[index];
    if (!option) return;
    if (option.value !== value) onChange(option.value);
    close(true);
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLDivElement>): void {
    if (disabled) return;
    if (!open) {
      if (
        event.key === "ArrowDown" ||
        event.key === "ArrowUp" ||
        event.key === "Enter" ||
        event.key === " "
      ) {
        event.preventDefault();
        openMenu();
      }
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((index) => Math.min(options.length - 1, index + 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((index) => Math.max(0, index - 1));
    } else if (event.key === "Home") {
      event.preventDefault();
      setActiveIndex(0);
    } else if (event.key === "End") {
      event.preventDefault();
      setActiveIndex(Math.max(0, options.length - 1));
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      select(activeIndex);
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close(true);
    } else if (event.key === "Tab") {
      close(false);
    }
  }

  return (
    <div
      className={`hp-select${open ? " is-open" : ""}`}
      ref={rootRef}
      onKeyDown={onKeyDown}
    >
      <button
        className="hp-select-trigger"
        type="button"
        ref={triggerRef}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={ariaLabel}
        onClick={() => {
          if (open) close(false);
          else openMenu();
        }}
      >
        <span className="hp-select-value">{selected?.label ?? "Не выбрано"}</span>
        <IconChevronDown />
      </button>

      {open ? (
        <div className="hp-select-menu" id={listId} role="listbox" aria-label={ariaLabel}>
          {options.map((option, index) => {
            const isSelected = option.value === value;
            return (
              <button
                className={`hp-select-option${isSelected ? " is-selected" : ""}${
                  index === activeIndex ? " is-active" : ""
                }`}
                type="button"
                role="option"
                aria-selected={isSelected}
                tabIndex={-1}
                key={option.value}
                ref={(node) => {
                  optionRefs.current[index] = node;
                }}
                onMouseEnter={() => setActiveIndex(index)}
                onFocus={() => setActiveIndex(index)}
                onClick={() => select(index)}
              >
                <span>{option.label}</span>
                {isSelected ? <IconCheckCircle /> : null}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
