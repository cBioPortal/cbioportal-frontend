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
    // The slider moves freely; the view update is
    // applied when the handle is released.
    const [dragValue, setDragValue] = React.useState(value);
    const latest = React.useRef(value);
    const onDrag = (v: number) => {
        latest.current = v;
        setDragValue(v);
    };
    React.useEffect(() => {
        latest.current = value;
        setDragValue(value);
    }, [value]);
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
                    value={dragValue}
                    onChange={onDrag}
                    onChangeComplete={() => onChange(latest.current)}
                    tooltip={false}
                />
            </div>
            <span style={{ whiteSpace: 'nowrap', minWidth: 52 }}>
                {dragValue === 0 ? 'all segs' : `≥ ${dragValue.toFixed(2)}`}
            </span>
        </div>
    );
}
