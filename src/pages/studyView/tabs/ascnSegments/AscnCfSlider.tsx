import * as React from 'react';
import Slider from 'react-rangeslider';
import 'react-rangeslider/lib/index.css';
import 'pages/resultsView/survival/styles.scss';

interface IAscnCfSliderProps {
    label: string;
    value: number;
    onChange: (value: number) => void;
    disabled?: boolean;
}

export default function AscnCfSlider(props: IAscnCfSliderProps) {
    const { label, value, onChange, disabled } = props;
    return (
        <div
            style={{
                display: 'flex',
                alignItems: 'center',
                opacity: disabled ? 0.5 : 1,
                pointerEvents: disabled ? 'none' : undefined,
            }}
        >
            <span style={{ whiteSpace: 'nowrap' }}>{label}</span>
            <div
                className="RangeSliderContainer"
                style={{ width: 200, paddingTop: 10, paddingBottom: 10 }}
            >
                <Slider
                    min={0}
                    max={1}
                    step={0.01}
                    value={value}
                    onChange={onChange}
                    tooltip={false}
                />
            </div>
            <span style={{ whiteSpace: 'nowrap', minWidth: 52 }}>
                {value === 0 ? 'all segs' : `≥ ${value.toFixed(2)}`}
            </span>
        </div>
    );
}
