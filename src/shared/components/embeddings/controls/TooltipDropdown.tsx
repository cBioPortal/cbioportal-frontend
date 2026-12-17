import * as React from 'react';
import AsyncSelect from 'react-select/async';

type TooltipFieldOption = { value: string; label: string };
type TooltipFieldGroup = { label: string; options: TooltipFieldOption[] };
type TooltipFieldItem = TooltipFieldOption | TooltipFieldGroup;

// Keeps the dropdown responsive when Genes holds every gene in the genome, not just a queried panel.
const MAX_OPTIONS_PER_GROUP = 50;

export interface TooltipDropDownProps {
    selectedFields: Set<string>;
    onSelectionChange: (selectedFields: Set<string>) => void;
    options: TooltipFieldItem[];
    // Omits the built-in "Tooltip fields:" label, for callers with their
    // own caption.
    hideLabel?: boolean;
    selectStyles?: { [key: string]: (base: any, state: any) => any };
    menuPlacement?: 'auto' | 'bottom' | 'top';
    placeholder?: string;
}

export class TooltipDropdown extends React.Component<TooltipDropDownProps> {
    private getMatchScore(
        option: TooltipFieldOption,
        searchTerm: string
    ): number {
        const label = option.label.toLowerCase();
        const search = searchTerm.toLowerCase();
        if (label === search) return 100;
        if (label.startsWith(search)) return 80;
        if (label.includes(search)) return 60;
        return 0;
    }

    private getDefaultOptions(): TooltipFieldItem[] {
        return this.props.options.map(item =>
            'options' in item
                ? {
                      ...item,
                      options: item.options.slice(0, MAX_OPTIONS_PER_GROUP),
                  }
                : item
        );
    }

    private loadOptions = async (
        inputValue: string
    ): Promise<TooltipFieldItem[]> => {
        if (!inputValue) {
            return this.getDefaultOptions();
        }

        const filteredGroups: TooltipFieldItem[] = [];
        for (const item of this.props.options) {
            if ('options' in item) {
                const scored = item.options
                    .map(option => ({
                        option,
                        score: this.getMatchScore(option, inputValue),
                    }))
                    .filter(scored => scored.score > 0)
                    .sort((a, b) => b.score - a.score)
                    .map(scored => scored.option);
                if (scored.length > 0) {
                    filteredGroups.push({
                        ...item,
                        options: scored.slice(0, MAX_OPTIONS_PER_GROUP),
                    });
                }
            } else if (this.getMatchScore(item, inputValue) > 0) {
                filteredGroups.push(item);
            }
        }
        return filteredGroups;
    };

    // Picking a field adds it to the tooltip; the picker then clears for
    // the next one. Added fields are removed from the tooltip rows.
    private handleFieldPicked = (picked: TooltipFieldOption | null) => {
        if (!picked) return;
        const next = new Set(this.props.selectedFields);
        next.add(picked.value);
        this.props.onSelectionChange(next);
    };

    private isNotYetAdded = (option: { value: string }) =>
        !this.props.selectedFields.has(option.value);

    render() {
        return (
            <div style={{ display: 'flex', alignItems: 'center' }}>
                {!this.props.hideLabel && (
                    <label
                        htmlFor="tooltip-fields-select"
                        style={{
                            marginRight: '8px',
                            whiteSpace: 'nowrap',
                            fontSize: '14px',
                        }}
                    >
                        Tooltip fields:
                    </label>
                )}
                <AsyncSelect
                    inputId="tooltip-fields-select"
                    aria-label="Tooltip fields"
                    name="tooltip-fields-select"
                    loadOptions={this.loadOptions}
                    defaultOptions={this.getDefaultOptions()}
                    loadingMessage={() => 'Searching...'}
                    menuPlacement={this.props.menuPlacement}
                    placeholder={this.props.placeholder}
                    value={null}
                    onChange={this.handleFieldPicked}
                    filterOption={this.isNotYetAdded}
                    styles={
                        this.props.selectStyles || {
                            container: (base: any) => ({
                                ...base,
                                width: '300px',
                            }),
                            control: (base: any) => ({
                                ...base,
                                fontSize: '14px',
                                minHeight: '34px',
                            }),
                            menu: (base: any) => ({
                                ...base,
                                zIndex: 9999,
                            }),
                        }
                    }
                />
            </div>
        );
    }
}

export default TooltipDropdown;
