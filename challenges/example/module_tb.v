`timescale 1ns/1ps

module module_tb;
    reg clk = 0;
    reg rst_n = 1;
    reg en = 0;
    reg a = 0;
    reg b = 0;
    wire [1:0] q;
    wire valid;
    integer state, stimulus;

    ghost_register dut (.clk(clk), .rst_n(rst_n), .en(en), .a(a), .b(b), .q(q), .valid(valid));

    task check_outputs(input [1:0] expected_q, input expected_valid);
        if ({q, valid} !== {expected_q, expected_valid})
            $fatal(1, "Unexpected output");
    endtask

    task reset_chip;
        begin
            #1 rst_n = 0;
            #1 check_outputs(0, 0);
            #1 rst_n = 1;
        end
    endtask

    task cycle(input enable, input in_a, input in_b);
        begin
            en = enable;
            a = in_a;
            b = in_b;
            #2 clk = 1;
            #2 clk = 0;
        end
    endtask

    initial begin
        for (state = 0; state < 4; state = state + 1) begin
            for (stimulus = 0; stimulus < 8; stimulus = stimulus + 1) begin
                reset_chip;
                cycle(1, state[1] ^ state[0], state[1]);
                cycle(stimulus[2], stimulus[1], stimulus[0]);
                if (stimulus[2])
                    check_outputs(
                        {state[0] ^ stimulus[0], state[1] ^ stimulus[1] ^ stimulus[0]},
                        ~(stimulus[1] ^ stimulus[0]) ^ state[0]
                    );
                else
                    check_outputs(state[1:0], 0);
            end
        end

        // Every check must run before the grader accepts this final line.
        $display("HARDWIRE_PASS");
        $finish;
    end
endmodule
